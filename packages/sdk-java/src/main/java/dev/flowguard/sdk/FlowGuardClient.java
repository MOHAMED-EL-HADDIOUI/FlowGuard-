package dev.flowguard.sdk;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import okhttp3.*;

import javax.servlet.*;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import java.util.regex.Pattern;

/**
 * FlowGuard Java SDK - Automated API Contract Testing
 */
public class FlowGuardClient {

    private static final ObjectMapper OBJECT_MAPPER = new ObjectMapper();
    private static final List<Pattern> PII_PATTERNS = Arrays.asList(
        Pattern.compile("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$"),  // email
        Pattern.compile("^\\d{3}-\\d{2}-\\d{4}$"),          // SSN
        Pattern.compile("^Bearer\\s+[A-Za-z0-9._-]+$"),     // Bearer token
        Pattern.compile("^[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+$"), // JWT
        Pattern.compile("^AKIA[0-9A-Z]{16}$")               // AWS key
    );

    private static final Set<String> DEFAULT_PII_FIELDS = new HashSet<>(Arrays.asList(
        "password", "passwd", "secret", "token", "access_token", "refresh_token",
        "id_token", "authorization", "api_key", "apikey", "x-api-key", "ssn",
        "social_security_number", "credit_card", "card_number", "card_no",
        "cvv", "cvc", "pin", "private_key", "client_secret", "session", "session_id",
        "cookie", "csrf", "nonce", "otp", "mfa_code", "recovery_code"
    ));

    private final Config config;
    private final OkHttpClient httpClient;
    private final BlockingQueue<Snapshot> buffer;
    private final ScheduledExecutorService scheduler;
    private final Set<String> piiFields;
    private final List<java.util.regex.Pattern> ignorePatterns;

    /**
     * Configuration for FlowGuard client
     */
    public static class Config {
        private String apiKey;
        private String service;
        private String env = "production";
        private String ingestUrl = "https://api.flowguard.dev/v1/ingest";
        private int batchSize = 100;
        private int flushIntervalMs = 10000;
        private int timeoutMs = 5000;
        private List<String> ignore = Arrays.asList("/health", "/healthz", "/metrics", "/ping", "/favicon.ico");
        private List<String> piiFields = new ArrayList<>();
        private boolean debug = false;

        public Config apiKey(String apiKey) { this.apiKey = apiKey; return this; }
        public Config service(String service) { this.service = service; return this; }
        public Config env(String env) { this.env = env; return this; }
        public Config ingestUrl(String ingestUrl) { this.ingestUrl = ingestUrl; return this; }
        public Config batchSize(int batchSize) { this.batchSize = batchSize; return this; }
        public Config flushIntervalMs(int flushIntervalMs) { this.flushIntervalMs = flushIntervalMs; return this; }
        public Config timeoutMs(int timeoutMs) { this.timeoutMs = timeoutMs; return this; }
        public Config ignore(List<String> ignore) { this.ignore = ignore; return this; }
        public Config piiFields(List<String> piiFields) { this.piiFields = piiFields; return this; }
        public Config debug(boolean debug) { this.debug = debug; return this; }
    }

    private static class Snapshot {
        String method;
        String path;
        Map<String, Object> requestSchema;
        Map<String, Object> responseSchema;
        String capturedAt;
        long latencyMs;
    }

    /**
     * Creates a new FlowGuard client
     */
    public FlowGuardClient(Config config) {
        this.config = config;
        this.httpClient = new OkHttpClient.Builder()
            .callTimeout(config.timeoutMs, TimeUnit.MILLISECONDS)
            .build();
        this.buffer = new LinkedBlockingQueue<>();
        this.scheduler = Executors.newScheduledThreadPool(1);
        this.piiFields = new HashSet<>(DEFAULT_PII_FIELDS);
        this.piiFields.addAll(config.piiFields);
        this.ignorePatterns = compileIgnorePatterns(config.ignore);

        // Start periodic flush
        this.scheduler.scheduleAtFixedRate(
            this::flush,
            config.flushIntervalMs,
            config.flushIntervalMs,
            TimeUnit.MILLISECONDS
        );
    }

    private List<java.util.regex.Pattern> compileIgnorePatterns(List<String> patterns) {
        List<java.util.regex.Pattern> compiled = new ArrayList<>();
        for (String pattern : patterns) {
            String escaped = Pattern.quote(pattern);
            String regex = escaped.replace("\\*\\*", ".*").replace("\\*", "[^/]*");
            compiled.add(java.util.regex.Pattern.compile("^" + regex + "$"));
        }
        return compiled;
    }

    private boolean shouldIgnore(String path) {
        for (java.util.regex.Pattern pattern : ignorePatterns) {
            if (pattern.matcher(path).matches()) {
                return true;
            }
        }
        return false;
    }

    /**
     * Record an HTTP transaction
     */
    public void record(String method, String path, Object requestBody, Object responseBody, int statusCode, long latencyMs) {
        if (shouldIgnore(path)) {
            return;
        }

        try {
            Snapshot snapshot = new Snapshot();
            snapshot.method = method;
            snapshot.path = path;
            snapshot.capturedAt = Instant.now().toString();
            snapshot.latencyMs = latencyMs;

            if (requestBody != null) {
                snapshot.requestSchema = inferSchema(redactPii(requestBody));
            }

            snapshot.responseSchema = new HashMap<>();
            Map<String, Object> statusSchema = inferSchema(redactPii(responseBody));
            snapshot.responseSchema.put(String.valueOf(statusCode), statusSchema);

            buffer.offer(snapshot);

            if (buffer.size() >= config.batchSize) {
                flush();
            }
        } catch (Exception e) {
            if (config.debug) {
                System.err.println("[FlowGuard] Record error: " + e.getMessage());
            }
        }
    }

    private Object redactPii(Object value) {
        if (value == null) return null;

        if (value instanceof String) {
            String str = (String) value;
            for (Pattern pattern : PII_PATTERNS) {
                if (pattern.matcher(str).matches()) {
                    return "[REDACTED]";
                }
            }
            return str;
        }

        if (value instanceof Map) {
            Map<?, ?> map = (Map<?, ?>) value;
            Map<String, Object> result = new HashMap<>();
            for (Map.Entry<?, ?> entry : map.entrySet()) {
                String key = String.valueOf(entry.getKey());
                if (piiFields.contains(key.toLowerCase())) {
                    result.put(key, "[REDACTED]");
                } else {
                    result.put(key, redactPii(entry.getValue()));
                }
            }
            return result;
        }

        if (value instanceof List) {
            List<?> list = (List<?>) value;
            List<Object> result = new ArrayList<>();
            for (Object item : list) {
                result.add(redactPii(item));
            }
            return result;
        }

        return value;
    }

    private Map<String, Object> inferSchema(Object value) {
        if (value == null) {
            return Collections.singletonMap("type", "null");
        }

        if (value instanceof String) {
            return Collections.singletonMap("type", "string");
        }

        if (value instanceof Boolean) {
            return Collections.singletonMap("type", "boolean");
        }

        if (value instanceof Number) {
            return Collections.singletonMap("type", "number");
        }

        if (value instanceof List) {
            List<?> list = (List<?>) value;
            Map<String, Object> schema = new HashMap<>();
            schema.put("type", "array");
            if (!list.isEmpty()) {
                schema.put("items", inferSchema(list.get(0)));
            } else {
                schema.put("items", Collections.singletonMap("type", "object"));
            }
            return schema;
        }

        if (value instanceof Map) {
            Map<?, ?> map = (Map<?, ?>) value;
            Map<String, Object> schema = new HashMap<>();
            schema.put("type", "object");

            Map<String, Object> properties = new HashMap<>();
            List<String> required = new ArrayList<>();

            for (Map.Entry<?, ?> entry : map.entrySet()) {
                String key = String.valueOf(entry.getKey());
                properties.put(key, inferSchema(entry.getValue()));
                required.add(key);
            }

            schema.put("properties", properties);
            schema.put("required", required);
            return schema;
        }

        return Collections.singletonMap("type", "string");
    }

    /**
     * Flush buffered snapshots to FlowGuard
     */
    public void flush() {
        List<Snapshot> snapshots = new ArrayList<>();
        buffer.drainTo(snapshots, config.batchSize);

        if (snapshots.isEmpty()) {
            return;
        }

        try {
            Map<String, Object> payload = new HashMap<>();
            payload.put("service", config.service);
            payload.put("env", config.env);
            payload.put("sdkVersion", "java-1.0.0");
            payload.put("snapshots", snapshots);

            String json = OBJECT_MAPPER.writeValueAsString(payload);

            RequestBody body = RequestBody.create(json, MediaType.parse("application/json"));
            Request request = new Request.Builder()
                .url(config.ingestUrl)
                .post(body)
                .addHeader("Authorization", "Bearer " + config.apiKey)
                .addHeader("Content-Type", "application/json")
                .build();

            try (Response response = httpClient.newCall(request).execute()) {
                if (config.debug && !response.isSuccessful()) {
                    System.err.println("[FlowGuard] Ingest failed: " + response.code());
                }
            }
        } catch (JsonProcessingException e) {
            if (config.debug) {
                System.err.println("[FlowGuard] Marshal error: " + e.getMessage());
            }
        } catch (IOException e) {
            if (config.debug) {
                System.err.println("[FlowGuard] Network error: " + e.getMessage());
            }
        }
    }

    /**
     * Shutdown the client gracefully
     */
    public void shutdown() {
        scheduler.shutdown();
        try {
            if (!scheduler.awaitTermination(5, TimeUnit.SECONDS)) {
                scheduler.shutdownNow();
            }
        } catch (InterruptedException e) {
            scheduler.shutdownNow();
        }
        flush();
    }

    /**
     * Normalize a path by replacing parameter values with :paramName
     */
    public static String normalizePath(String path, Map<String, String> params) {
        if (params == null || params.isEmpty()) {
            return path;
        }

        String result = path;
        List<String> keys = new ArrayList<>(params.keySet());
        keys.sort((a, b) -> Integer.compare(b.length(), a.length()));

        for (String key : keys) {
            String value = params.get(key);
            if (value != null && !value.isEmpty()) {
                String escaped = Pattern.quote(value);
                result = result.replaceAll("/" + escaped + "(?=/|$)", "/:" + key);
            }
        }

        return result;
    }
}
