package dev.flowguard.sdk;

import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.util.ContentCachingRequestWrapper;
import org.springframework.web.util.ContentCachingResponseWrapper;

import javax.servlet.FilterChain;
import javax.servlet.ServletException;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/**
 * Spring Boot Filter for FlowGuard
 */
public class FlowGuardFilter extends OncePerRequestFilter {

    private final FlowGuardClient client;

    public FlowGuardFilter(FlowGuardClient client) {
        this.client = client;
    }

    @Override
    protected void doFilterInternal(
        HttpServletRequest request,
        HttpServletResponse response,
        FilterChain filterChain
    ) throws ServletException, IOException {

        // Skip ignored paths
        if (client.shouldIgnore(request.getRequestURI())) {
            filterChain.doFilter(request, response);
            return;
        }

        // Wrap request and response to capture bodies
        ContentCachingRequestWrapper requestWrapper = new ContentCachingRequestWrapper(request);
        ContentCachingResponseWrapper responseWrapper = new ContentCachingResponseWrapper(response);

        long startTime = System.currentTimeMillis();

        try {
            filterChain.doFilter(requestWrapper, responseWrapper);
        } finally {
            long latencyMs = System.currentTimeMillis() - startTime;

            // Extract request body
            Object requestBody = extractBody(requestWrapper);

            // Extract response body
            Object responseBody = extractBody(responseWrapper);

            // Normalize path using path variables if available
            String path = normalizePath(request);

            // Record the transaction
            client.record(
                request.getMethod(),
                path,
                requestBody,
                responseBody,
                responseWrapper.getStatus(),
                latencyMs
            );

            // Copy response body back to response
            responseWrapper.copyBodyToResponse();
        }
    }

    private Object extractBody(ContentCachingRequestWrapper request) {
        byte[] content = request.getContentAsByteArray();
        if (content.length == 0) {
            return null;
        }
        try {
            return FlowGuardClient.OBJECT_MAPPER.readValue(
                new String(content, StandardCharsets.UTF_8),
                Object.class
            );
        } catch (Exception e) {
            return null;
        }
    }

    private Object extractBody(ContentCachingResponseWrapper response) {
        byte[] content = response.getContentAsByteArray();
        if (content.length == 0) {
            return null;
        }
        try {
            return FlowGuardClient.OBJECT_MAPPER.readValue(
                new String(content, StandardCharsets.UTF_8),
                Object.class
            );
        } catch (Exception e) {
            return null;
        }
    }

    private String normalizePath(HttpServletRequest request) {
        // Extract path variables from Spring
        Map<String, String> pathVariables = new HashMap<>();
        String path = request.getRequestURI();

        // Spring doesn't expose path variables directly in filter
        // For full path normalization, use HandlerInterceptor instead
        // This is a basic implementation

        return path;
    }
}
