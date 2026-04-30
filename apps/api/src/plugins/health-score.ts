import { pool } from '../db.js';

/**
 * Service Health Scoring Algorithm
 * 
 * Calculates a health score (0-100) based on multiple factors:
 * - Breaking changes frequency
 * - Response latency trends
 * - Error rate
 * - Contract stability
 * - Dependency health
 */

export interface HealthFactors {
  breakingChangesLast7Days: number;
  breakingChangesLast30Days: number;
  totalChangesLast30Days: number;
  avgLatencyMs: number;
  p99LatencyMs: number;
  errorRate: number; // 0-1
  contractCoverage: number; // 0-1
  dependencyHealthScore: number; // 0-100
  uptimePercentage: number; // 0-100
}

export interface HealthScore {
  score: number; // 0-100
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  factors: HealthFactors;
  breakdown: {
    stability: number;
    performance: number;
    reliability: number;
  };
  recommendations: string[];
}

/**
 * Calculate health score for a service
 */
export async function calculateHealthScore(serviceId: string): Promise<HealthScore> {
  const factors = await gatherHealthFactors(serviceId);
  
  // Calculate sub-scores
  const stabilityScore = calculateStabilityScore(factors);
  const performanceScore = calculatePerformanceScore(factors);
  const reliabilityScore = calculateReliabilityScore(factors);
  
  // Weighted average
  const score = Math.round(
    stabilityScore * 0.4 +
    performanceScore * 0.3 +
    reliabilityScore * 0.3
  );
  
  const grade = calculateGrade(score);
  const recommendations = generateRecommendations(factors, score);
  
  // Store the score
  await storeHealthScore(serviceId, score, factors);
  
  return {
    score,
    grade,
    factors,
    breakdown: {
      stability: stabilityScore,
      performance: performanceScore,
      reliability: reliabilityScore,
    },
    recommendations,
  };
}

/**
 * Gather health factors from database
 */
async function gatherHealthFactors(serviceId: string): Promise<HealthFactors> {
  // Get breaking changes
  const changesResult = await pool.query(
    `SELECT 
       COUNT(*) FILTER (WHERE has_breaking = true AND detected_at > now() - interval '7 days') as breaking_7d,
       COUNT(*) FILTER (WHERE has_breaking = true AND detected_at > now() - interval '30 days') as breaking_30d,
       COUNT(*) FILTER (WHERE detected_at > now() - interval '30 days') as total_30d
     FROM change_events ce
     JOIN endpoints ep ON ce.endpoint_id = ep.id
     JOIN environments ev ON ep.env_id = ev.id
     WHERE ev.service_id = $1`,
    [serviceId]
  );
  
  const changes = changesResult.rows[0] || {};
  
  // Get latency metrics (would come from monitoring in production)
  const latencyResult = await pool.query(
    `SELECT 
       AVG(latency_ms) FILTER (WHERE captured_at > now() - interval '24 hours') as avg_latency,
       PERCENTILE_CONT(0.99) WITHIN GROUP (ORDER BY latency_ms) FILTER (WHERE captured_at > now() - interval '24 hours') as p99_latency
     FROM schema_versions sv
     JOIN endpoints ep ON sv.endpoint_id = ep.id
     JOIN environments ev ON ep.env_id = ev.id
     WHERE ev.service_id = $1`,
    [serviceId]
  );
  
  const latency = latencyResult.rows[0] || {};
  
  return {
    breakingChangesLast7Days: parseInt(changes.breaking_7d) || 0,
    breakingChangesLast30Days: parseInt(changes.breaking_30d) || 0,
    totalChangesLast30Days: parseInt(changes.total_30d) || 0,
    avgLatencyMs: parseFloat(latency.avg_latency) || 0,
    p99LatencyMs: parseFloat(latency.p99_latency) || 0,
    errorRate: 0, // Would come from monitoring
    contractCoverage: 1, // Would calculate from endpoint coverage
    dependencyHealthScore: 100, // Would calculate from dependencies
    uptimePercentage: 100, // Would come from monitoring
  };
}

/**
 * Calculate stability score based on change frequency
 */
function calculateStabilityScore(factors: HealthFactors): number {
  let score = 100;
  
  // Breaking changes in last 7 days (heavy penalty)
  if (factors.breakingChangesLast7Days > 0) {
    score -= Math.min(factors.breakingChangesLast7Days * 15, 45);
  }
  
  // Breaking changes in last 30 days
  if (factors.breakingChangesLast30Days > 0) {
    score -= Math.min(factors.breakingChangesLast30Days * 5, 25);
  }
  
  // High change frequency (even non-breaking)
  if (factors.totalChangesLast30Days > 20) {
    score -= 10;
  }
  if (factors.totalChangesLast30Days > 50) {
    score -= 10;
  }
  
  return Math.max(0, Math.min(100, score));
}

/**
 * Calculate performance score based on latency
 */
function calculatePerformanceScore(factors: HealthFactors): number {
  let score = 100;
  
  // Average latency penalties
  if (factors.avgLatencyMs > 100) score -= 10;
  if (factors.avgLatencyMs > 250) score -= 15;
  if (factors.avgLatencyMs > 500) score -= 15;
  if (factors.avgLatencyMs > 1000) score -= 10;
  
  // P99 latency penalties
  if (factors.p99LatencyMs > 500) score -= 10;
  if (factors.p99LatencyMs > 1000) score -= 15;
  if (factors.p99LatencyMs > 2000) score -= 15;
  
  return Math.max(0, Math.min(100, score));
}

/**
 * Calculate reliability score based on errors and uptime
 */
function calculateReliabilityScore(factors: HealthFactors): number {
  let score = 100;
  
  // Error rate penalty
  score -= factors.errorRate * 50;
  
  // Uptime penalty
  if (factors.uptimePercentage < 100) {
    score -= (100 - factors.uptimePercentage) * 2;
  }
  
  // Contract coverage bonus/penalty
  score += (factors.contractCoverage - 0.8) * 20;
  
  // Dependency health
  score += (factors.dependencyHealthScore - 80) * 0.2;
  
  return Math.max(0, Math.min(100, score));
}

/**
 * Convert score to letter grade
 */
function calculateGrade(score: number): 'A' | 'B' | 'C' | 'D' | 'F' {
  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= 70) return 'C';
  if (score >= 60) return 'D';
  return 'F';
}

/**
 * Generate recommendations based on health factors
 */
function generateRecommendations(factors: HealthFactors, score: number): string[] {
  const recommendations: string[] = [];
  
  if (factors.breakingChangesLast7Days > 2) {
    recommendations.push(
      'High frequency of breaking changes detected. Consider implementing stricter API review processes.'
    );
  }
  
  if (factors.avgLatencyMs > 250) {
    recommendations.push(
      `Average latency (${Math.round(factors.avgLatencyMs)}ms) is above recommended threshold. Consider performance optimization.`
    );
  }
  
  if (factors.p99LatencyMs > 1000) {
    recommendations.push(
      `P99 latency (${Math.round(factors.p99LatencyMs)}ms) indicates occasional slow responses. Investigate outliers.`
    );
  }
  
  if (factors.totalChangesLast30Days > 50) {
    recommendations.push(
      'High change frequency may indicate unstable API. Consider batching changes or improving development workflow.'
    );
  }
  
  if (score >= 90 && factors.breakingChangesLast30Days === 0) {
    recommendations.push(
      'Excellent health! Your API is stable and performing well.'
    );
  }
  
  if (recommendations.length === 0) {
    recommendations.push('No specific recommendations. Continue monitoring.');
  }
  
  return recommendations;
}

/**
 * Store health score in database
 */
async function storeHealthScore(serviceId: string, score: number, factors: HealthFactors): Promise<void> {
  await pool.query(
    `INSERT INTO health_scores (service_id, score, factors)
     VALUES ($1, $2, $3)
     ON CONFLICT (service_id) DO UPDATE SET
       score = EXCLUDED.score,
       factors = EXCLUDED.factors,
       calculated_at = now()
     WHERE health_scores.score IS DISTINCT FROM EXCLUDED.score`,
    [serviceId, score, JSON.stringify(factors)]
  );
}

/**
 * Get latest health score for a service
 */
export async function getHealthScore(serviceId: string): Promise<HealthScore | null> {
  const result = await pool.query(
    `SELECT * FROM health_scores
     WHERE service_id = $1
     ORDER BY calculated_at DESC
     LIMIT 1`,
    [serviceId]
  );
  
  if (result.rows.length === 0) {
    return null;
  }
  
  const row = result.rows[0];
  const factors = row.factors as HealthFactors;
  
  return {
    score: row.score,
    grade: calculateGrade(row.score),
    factors,
    breakdown: {
      stability: calculateStabilityScore(factors),
      performance: calculatePerformanceScore(factors),
      reliability: calculateReliabilityScore(factors),
    },
    recommendations: generateRecommendations(factors, row.score),
  };
}

/**
 * Calculate health scores for all services in an organization
 */
export async function calculateOrgHealthScores(orgId: string): Promise<void> {
  const servicesResult = await pool.query(
    `SELECT id FROM services WHERE org_id = $1`,
    [orgId]
  );
  
  for (const service of servicesResult.rows) {
    await calculateHealthScore(service.id);
  }
}
