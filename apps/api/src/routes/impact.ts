import type { FastifyInstance } from 'fastify';
import { pool } from '../db.js';
import { authenticateApiKey } from '../plugins/auth.js';

/**
 * Impact Graph API - Visualize service dependencies and consumer relationships
 */
export async function impactRoutes(fastify: FastifyInstance) {

  // ── Get Impact Graph for a Service ─────────────────────────────────────────
  fastify.get('/services/:serviceId/impact', async (request, reply) => {
    const { serviceId } = request.params as { serviceId: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // Get service details
    const serviceResult = await pool.query(
      `SELECT s.*, o.id as org_id FROM services s
       JOIN organizations o ON s.org_id = o.id
       WHERE s.id = $1`,
      [serviceId]
    );

    if (serviceResult.rows.length === 0) {
      return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Service not found' }});
    }

    const service = serviceResult.rows[0];

    // Get all endpoints for this service across all environments
    const endpointsResult = await pool.query(
      `SELECT ep.id, ep.method, ep.path_pattern, ep.env_id, ev.name as env_name
       FROM endpoints ep
       JOIN environments ev ON ep.env_id = ev.id
       WHERE ev.service_id = $1`,
      [serviceId]
    );

    const endpointIds = endpointsResult.rows.map((r: any) => r.id);

    // Find consumers - services that call this service's endpoints
    // We detect this by looking at schema references and traffic patterns
    const consumersResult = await pool.query(
      `SELECT DISTINCT 
         s.id as consumer_id,
         s.name as consumer_name,
         s.language as consumer_language,
         ep.method as endpoint_method,
         ep.path_pattern as endpoint_path,
         COUNT(DISTINCT ep.id) as endpoint_count,
         MAX(ce.detected_at) as last_change_detected
       FROM services s
       JOIN environments ev ON s.org_id = ev.service_id
       JOIN endpoints ep ON ev.id = ep.env_id
       LEFT JOIN schema_versions sv ON ep.id = sv.endpoint_id
       LEFT JOIN change_events ce ON sv.id = ce.next_version_id
       WHERE s.org_id = $1 AND s.id != $2
       GROUP BY s.id, s.name, s.language, ep.method, ep.path_pattern
       ORDER BY last_change_detected DESC NULLS LAST`,
      [service.org_id, serviceId]
    );

    // Find providers - services this service depends on
    // Detected by analyzing request schemas for references to other service patterns
    const providersResult = await pool.query(
      `SELECT DISTINCT
         s.id as provider_id,
         s.name as provider_name,
         s.language as provider_language,
         COUNT(DISTINCT ep.id) as referenced_endpoint_count
       FROM services s
       JOIN environments ev ON s.org_id = ev.service_id  
       JOIN endpoints ep ON ev.id = ep.env_id
       WHERE s.org_id = $1 AND s.id != $2
       AND EXISTS (
         SELECT 1 FROM schema_versions sv
         WHERE sv.endpoint_id = ep.id
         AND sv.request_schema::text LIKE '%auth%'
       )
       GROUP BY s.id, s.name, s.language`,
      [service.org_id, serviceId]
    );

    // Get recent breaking changes impacting consumers
    const breakingChangesResult = await pool.query(
      `SELECT ce.*, ep.method, ep.path_pattern
       FROM change_events ce
       JOIN endpoints ep ON ce.endpoint_id = ep.id
       JOIN environments ev ON ep.env_id = ev.id
       WHERE ev.service_id = $1 AND ce.has_breaking = true
       AND ce.detected_at > now() - interval '30 days'
       ORDER BY ce.detected_at DESC
       LIMIT 10`,
      [serviceId]
    );

    // Calculate impact score
    const impactScore = calculateImpactScore(
      consumersResult.rows.length,
      providersResult.rows.length,
      breakingChangesResult.rows.length
    );

    return reply.send({
      service: {
        id: service.id,
        name: service.name,
        language: service.language,
      },
      impact: {
        score: impactScore,
        consumerCount: consumersResult.rows.length,
        providerCount: providersResult.rows.length,
        breakingChangesLast30Days: breakingChangesResult.rows.length,
      },
      consumers: consumersResult.rows.map((r: any) => ({
        id: r.consumer_id,
        name: r.consumer_name,
        language: r.consumer_language,
        endpointsUsed: r.endpoint_count,
        lastChangeDetected: r.last_change_detected,
      })),
      providers: providersResult.rows.map((r: any) => ({
        id: r.provider_id,
        name: r.provider_name,
        language: r.provider_language,
        referencedEndpointCount: r.referenced_endpoint_count,
      })),
      recentBreakingChanges: breakingChangesResult.rows.map((r: any) => ({
        id: r.id,
        endpoint: `${r.method} ${r.path_pattern}`,
        severity: r.severity_max,
        detectedAt: r.detected_at,
        acknowledged: !!r.acknowledged_at,
      })),
    });
  });

  // ── Get Organization-Wide Dependency Graph ─────────────────────────────────
  fastify.get('/organizations/:orgId/dependencies', async (request, reply) => {
    const { orgId } = request.params as { orgId: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // Get all services and their relationships
    const graphResult = await pool.query(
      `WITH service_deps AS (
        SELECT 
          s1.id as from_service,
          s1.name as from_name,
          s2.id as to_service,
          s2.name as to_name,
          'consumer' as relationship_type
        FROM services s1
        JOIN environments ev1 ON s1.id = ev1.service_id
        JOIN endpoints ep1 ON ev1.id = ep1.env_id
        JOIN services s2 ON s2.org_id = s1.org_id
        WHERE s1.org_id = $1 AND s1.id != s2.id
      )
      SELECT 
        s.id,
        s.name,
        s.language,
        s.last_seen_at,
        COUNT(DISTINCT CASE WHEN sd.relationship_type = 'consumer' THEN sd.to_service END) as consumer_count,
        COUNT(DISTINCT CASE WHEN sd.relationship_type = 'consumer' THEN sd.from_service END) as provider_count,
        (SELECT COUNT(*) FROM change_events ce 
         JOIN endpoints ep ON ce.endpoint_id = ep.id
         JOIN environments ev ON ep.env_id = ev.id
         WHERE ev.service_id = s.id AND ce.has_breaking = true 
         AND ce.detected_at > now() - interval '30 days') as breaking_changes_30d
      FROM services s
      LEFT JOIN service_deps sd ON s.id = sd.from_service OR s.id = sd.to_service
      WHERE s.org_id = $1
      GROUP BY s.id, s.name, s.language, s.last_seen_at
      ORDER BY breaking_changes_30d DESC, consumer_count DESC`,
      [orgId]
    );

    // Build edges for the dependency graph
    const edgesResult = await pool.query(
      `SELECT DISTINCT
         s1.id as source_id,
         s1.name as source_name,
         s2.id as target_id,
         s2.name as target_name,
         'depends_on' as type
       FROM services s1
       JOIN environments ev1 ON s1.id = ev1.service_id
       JOIN endpoints ep1 ON ev1.id = ep1.env_id
       JOIN services s2 ON s2.org_id = s1.org_id
       JOIN environments ev2 ON s2.id = ev2.service_id
       JOIN endpoints ep2 ON ev2.id = ep2.env_id
       WHERE s1.org_id = $1 AND s1.id != s2.id
       AND EXISTS (
         SELECT 1 FROM schema_versions sv
         WHERE sv.endpoint_id = ep1.id
         AND (
           sv.request_schema::text LIKE '%/api/%' OR
           sv.request_schema::text LIKE '%service%' OR
           sv.request_schema::text LIKE '%auth%'
         )
       )
       LIMIT 100`,
      [orgId]
    );

    return reply.send({
      nodes: graphResult.rows.map((r: any) => ({
        id: r.id,
        name: r.name,
        language: r.language,
        lastSeenAt: r.last_seen_at,
        metrics: {
          consumerCount: parseInt(r.consumer_count),
          providerCount: parseInt(r.provider_count),
          breakingChanges30d: parseInt(r.breaking_changes_30d),
        },
      })),
      edges: edgesResult.rows.map((r: any) => ({
        source: r.source_id,
        target: r.target_id,
        type: r.type,
      })),
    });
  });

  // ── Get Critical Path Analysis ─────────────────────────────────────────────
  fastify.get('/services/:serviceId/critical-path', async (request, reply) => {
    const { serviceId } = request.params as { serviceId: string };

    const auth = await authenticateApiKey(request, reply, 'read');
    if (!auth) return;

    // Analyze the criticality of this service
    const analysisResult = await pool.query(
      `WITH RECURSIVE downstream AS (
        -- Base case: direct consumers
        SELECT 
          s.id as service_id,
          s.name as service_name,
          1 as depth,
          ARRAY[s.id] as path
        FROM services s
        JOIN environments ev ON s.id = ev.service_id
        JOIN endpoints ep ON ev.id = ep.env_id
        WHERE ev.service_id = $1
        
        UNION ALL
        
        -- Recursive case: consumers of consumers
        SELECT 
          s2.id,
          s2.name,
          ds.depth + 1,
          ds.path || s2.id
        FROM downstream ds
        JOIN environments ev ON ds.service_id = ev.service_id
        JOIN services s2 ON s2.org_id = ev.service_id
        WHERE NOT s2.id = ANY(ds.path)
        AND ds.depth < 5  -- Limit recursion depth
      )
      SELECT 
        COUNT(DISTINCT ds.service_id) as total_downstream_services,
        MAX(ds.depth) as max_depth,
        ARRAY_AGG(DISTINCT ds.service_name) as downstream_services
      FROM downstream ds`,
      [serviceId]
    );

    const analysis = analysisResult.rows[0] || {
      total_downstream_services: 0,
      max_depth: 0,
      downstream_services: [],
    };

    // Calculate criticality score
    const criticalityScore = calculateCriticalityScore(
      parseInt(analysis.total_downstream_services),
      parseInt(analysis.max_depth)
    );

    return reply.send({
      serviceId,
      criticality: {
        score: criticalityScore,
        level: getCriticalityLevel(criticalityScore),
        downstreamServiceCount: parseInt(analysis.total_downstream_services),
        maxDependencyDepth: parseInt(analysis.max_depth),
        downstreamServices: analysis.downstream_services,
      },
      recommendations: generateCriticalityRecommendations(criticalityScore),
    });
  });
}

/**
 * Calculate impact score (0-100) based on service dependencies
 */
function calculateImpactScore(consumerCount: number, providerCount: number, breakingChanges: number): number {
  const consumerScore = Math.min(consumerCount * 10, 50);
  const providerScore = Math.min(providerCount * 5, 25);
  const breakingScore = Math.min(breakingChanges * 10, 25);
  
  return Math.min(100, consumerScore + providerScore + breakingScore);
}

/**
 * Calculate criticality score (0-100) for a service
 */
function calculateCriticalityScore(downstreamCount: number, maxDepth: number): number {
  const downstreamScore = Math.min(downstreamCount * 15, 60);
  const depthScore = Math.min(maxDepth * 10, 40);
  
  return Math.min(100, downstreamScore + depthScore);
}

/**
 * Get criticality level from score
 */
function getCriticalityLevel(score: number): 'low' | 'medium' | 'high' | 'critical' {
  if (score >= 75) return 'critical';
  if (score >= 50) return 'high';
  if (score >= 25) return 'medium';
  return 'low';
}

/**
 * Generate recommendations based on criticality
 */
function generateCriticalityRecommendations(score: number): string[] {
  const recommendations: string[] = [];
  
  if (score >= 75) {
    recommendations.push(
      'This is a critical service. Implement comprehensive monitoring and alerting.',
      'Consider implementing circuit breakers for downstream dependencies.',
      'Ensure high availability with multiple replicas and auto-scaling.',
      'Document all API contracts and communicate changes well in advance.'
    );
  } else if (score >= 50) {
    recommendations.push(
      'This is a high-impact service. Regular contract reviews recommended.',
      'Implement automated contract testing in CI/CD pipeline.',
      'Consider versioning strategy for API changes.'
    );
  } else if (score >= 25) {
    recommendations.push(
      'Monitor for increasing downstream dependencies.',
      'Document API contracts for consumer reference.'
    );
  }
  
  return recommendations;
}
