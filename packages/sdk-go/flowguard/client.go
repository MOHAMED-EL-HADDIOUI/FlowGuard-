package flowguard

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"
)

// Config holds the FlowGuard client configuration
type Config struct {
	// APIKey is your FlowGuard API key (fg_live_xxxx)
	APIKey string
	// Service is the unique name for your service
	Service string
	// Env is the deployment environment (default: "production")
	Env string
	// IngestURL is the FlowGuard ingestion endpoint (default: https://api.flowguard.dev/v1/ingest)
	IngestURL string
	// BatchSize is the max snapshots per flush (default: 100)
	BatchSize int
	// FlushInterval is the time between flushes (default: 10s)
	FlushInterval time.Duration
	// Timeout is the HTTP request timeout (default: 5s)
	Timeout time.Duration
	// Ignore is a list of path patterns to skip (default: /health, /healthz, /metrics, /ping, /favicon.ico)
	Ignore []string
	// PIIFields is a list of additional field names to redact
	PIIFields []string
	// Debug enables debug logging
	Debug bool
	// HTTPClient is an optional custom HTTP client
	HTTPClient *http.Client
}

// Snapshot represents a captured HTTP transaction
type Snapshot struct {
	Method         string                 `json:"method"`
	Path           string                 `json:"path"`
	RequestSchema  map[string]interface{} `json:"requestSchema,omitempty"`
	ResponseSchema map[string]interface{} `json:"responseSchema"`
	CapturedAt     string                 `json:"capturedAt"`
	LatencyMs      int64                  `json:"latencyMs,omitempty"`
}

// Client is the FlowGuard SDK client
type Client struct {
	config         Config
	buffer         []Snapshot
	bufferMu       sync.Mutex
	flushTimer     *time.Timer
	stopChan       chan struct{}
	ignorePatterns []*regexp.Regexp
	piiFields      map[string]struct{}
	httpClient     *http.Client
}

// DefaultPIIFields contains the default PII field names to redact
var DefaultPIIFields = map[string]struct{}{
	"password": {}, "passwd": {}, "secret": {}, "token": {}, "access_token": {}, "refresh_token": {},
	"id_token": {}, "authorization": {}, "api_key": {}, "apikey": {}, "x-api-key": {}, "ssn": {},
	"social_security_number": {}, "credit_card": {}, "card_number": {}, "card_no": {},
	"cvv": {}, "cvc": {}, "pin": {}, "private_key": {}, "client_secret": {}, "session": {}, "session_id": {},
	"cookie": {}, "csrf": {}, "nonce": {}, "otp": {}, "mfa_code": {}, "recovery_code": {},
}

// PIIPatterns contains regex patterns for PII detection
var PIIPatterns = []*regexp.Regexp{
	regexp.MustCompile(`^[^\s@]+@[^\s@]+\.[^\s@]+$`),                 // email
	regexp.MustCompile(`^\d{3}-\d{2}-\d{4}$`),                        // SSN
	regexp.MustCompile(`^Bearer\s+[A-Za-z0-9._-]+$`),                 // Bearer token
	regexp.MustCompile(`^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$`), // JWT
	regexp.MustCompile(`^AKIA[0-9A-Z]{16}$`),                         // AWS key
}

// New creates a new FlowGuard client
func New(cfg Config) *Client {
	// Set defaults
	if cfg.Env == "" {
		cfg.Env = "production"
	}
	if cfg.IngestURL == "" {
		cfg.IngestURL = "https://api.flowguard.dev/v1/ingest"
	}
	if cfg.BatchSize == 0 {
		cfg.BatchSize = 100
	}
	if cfg.FlushInterval == 0 {
		cfg.FlushInterval = 10 * time.Second
	}
	if cfg.Timeout == 0 {
		cfg.Timeout = 5 * time.Second
	}
	if len(cfg.Ignore) == 0 {
		cfg.Ignore = []string{"/health", "/healthz", "/metrics", "/ping", "/favicon.ico"}
	}

	// Compile ignore patterns
	ignorePatterns := make([]*regexp.Regexp, 0, len(cfg.Ignore))
	for _, pattern := range cfg.Ignore {
		escaped := regexp.QuoteMeta(pattern)
		regexPattern := strings.ReplaceAll(escaped, `\*\*`, ".*")
		regexPattern = strings.ReplaceAll(regexPattern, `\*`, "[^/]*")
		ignorePatterns = append(ignorePatterns, regexp.MustCompile("^"+regexPattern+"$"))
	}

	// Build PII fields map
	piiFields := make(map[string]struct{})
	for k, v := range DefaultPIIFields {
		piiFields[k] = v
	}
	for _, field := range cfg.PIIFields {
		piiFields[strings.ToLower(field)] = struct{}{}
	}

	// HTTP client
	httpClient := cfg.HTTPClient
	if httpClient == nil {
		httpClient = &http.Client{
			Timeout: cfg.Timeout,
		}
	}

	client := &Client{
		config:         cfg,
		buffer:         make([]Snapshot, 0, cfg.BatchSize),
		stopChan:       make(chan struct{}),
		ignorePatterns: ignorePatterns,
		piiFields:      piiFields,
		httpClient:     httpClient,
	}

	// Start flush timer
	client.startFlushTimer()

	return client
}

// startFlushTimer starts the background flush timer
func (c *Client) startFlushTimer() {
	c.flushTimer = time.AfterFunc(c.config.FlushInterval, c.flushLoop)
}

// flushLoop is called when the timer fires
func (c *Client) flushLoop() {
	c.Flush()
	c.flushTimer.Reset(c.config.FlushInterval)
}

// shouldIgnore checks if a path should be ignored
func (c *Client) shouldIgnore(path string) bool {
	for _, pattern := range c.ignorePatterns {
		if pattern.MatchString(path) {
			return true
		}
	}
	return false
}

// redactPII recursively redacts PII from a value
func (c *Client) redactPII(value interface{}) interface{} {
	if value == nil {
		return nil
	}

	switch v := value.(type) {
	case string:
		for pattern := range PIIPatterns {
			if PIIPatterns[pattern].MatchString(v) {
				return "[REDACTED]"
			}
		}
		return v
	case map[string]interface{}:
		result := make(map[string]interface{}, len(v))
		for k, val := range v {
			if _, isPII := c.piiFields[strings.ToLower(k)]; isPII {
				result[k] = "[REDACTED]"
			} else {
				result[k] = c.redactPII(val)
			}
		}
		return result
	case []interface{}:
		result := make([]interface{}, len(v))
		for i, item := range v {
			result[i] = c.redactPII(item)
		}
		return result
	default:
		return v
	}
}

// inferSchema infers a JSON Schema from a Go value
func (c *Client) inferSchema(value interface{}) map[string]interface{} {
	if value == nil {
		return map[string]interface{}{"type": "null"}
	}

	switch v := value.(type) {
	case string:
		return map[string]interface{}{"type": "string"}
	case bool:
		return map[string]interface{}{"type": "boolean"}
	case float32, float64, int, int8, int16, int32, int64, uint, uint8, uint16, uint32, uint64:
		return map[string]interface{}{"type": "number"}
	case []interface{}:
		schema := map[string]interface{}{"type": "array"}
		if len(v) > 0 {
			schema["items"] = c.inferSchema(v[0])
		} else {
			schema["items"] = map[string]interface{}{"type": "object"}
		}
		return schema
	case map[string]interface{}:
		properties := make(map[string]interface{}, len(v))
		required := make([]string, 0, len(v))
		for k, val := range v {
			properties[k] = c.inferSchema(val)
			required = append(required, k)
		}
		return map[string]interface{}{
			"type":       "object",
			"properties": properties,
			"required":   required,
		}
	default:
		return map[string]interface{}{"type": "string"}
	}
}

// Record captures an HTTP transaction
func (c *Client) Record(method, path string, requestBody, responseBody interface{}, statusCode int, latencyMs int64) {
	if c.shouldIgnore(path) {
		return
	}

	c.bufferMu.Lock()
	defer c.bufferMu.Unlock()

	// Redact PII
	cleanRequest := c.redactPII(requestBody)
	cleanResponse := c.redactPII(responseBody)

	snapshot := Snapshot{
		Method:     method,
		Path:       path,
		CapturedAt: time.Now().UTC().Format(time.RFC3339),
		LatencyMs:  latencyMs,
	}

	if cleanRequest != nil {
		snapshot.RequestSchema = c.inferSchema(cleanRequest)
	}

	snapshot.ResponseSchema = map[string]interface{}{
		fmt.Sprintf("%d", statusCode): c.inferSchema(cleanResponse),
	}

	c.buffer = append(c.buffer, snapshot)

	if len(c.buffer) >= c.config.BatchSize {
		c.flush()
	}
}

// Flush sends buffered snapshots to FlowGuard
func (c *Client) Flush() {
	c.bufferMu.Lock()
	defer c.bufferMu.Unlock()
	c.flush()
}

// flush sends buffered snapshots (must be called with lock held)
func (c *Client) flush() {
	if len(c.buffer) == 0 {
		return
	}

	snapshots := make([]Snapshot, len(c.buffer))
	copy(snapshots, c.buffer)
	c.buffer = c.buffer[:0]

	payload := map[string]interface{}{
		"service":    c.config.Service,
		"env":        c.config.Env,
		"sdkVersion": "go-1.0.0",
		"snapshots":  snapshots,
	}

	body, err := json.Marshal(payload)
	if err != nil {
		if c.config.Debug {
			fmt.Printf("[FlowGuard] Marshal error: %v\n", err)
		}
		return
	}

	req, err := http.NewRequestWithContext(context.Background(), "POST", c.config.IngestURL, bytes.NewReader(body))
	if err != nil {
		if c.config.Debug {
			fmt.Printf("[FlowGuard] Request error: %v\n", err)
		}
		return
	}

	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+c.config.APIKey)

	resp, err := c.httpClient.Do(req)
	if err != nil {
		if c.config.Debug {
			fmt.Printf("[FlowGuard] Network error: %v\n", err)
		}
		return
	}
	defer resp.Body.Close()

	if c.config.Debug && resp.StatusCode >= 400 {
		respBody, _ := io.ReadAll(resp.Body)
		fmt.Printf("[FlowGuard] Ingest failed: %d %s\n", resp.StatusCode, string(respBody))
	}
}

// Shutdown gracefully shuts down the client
func (c *Client) Shutdown(ctx context.Context) error {
	// Stop the flush timer
	if c.flushTimer != nil {
		c.flushTimer.Stop()
	}

	// Signal stop
	close(c.stopChan)

	// Final flush
	c.Flush()

	return nil
}

// NormalizePath converts a path with actual values to a pattern with :param placeholders
func NormalizePath(path string, params map[string]string) string {
	if len(params) == 0 {
		return path
	}

	result := path
	// Sort by length (longest first) to avoid partial replacements
	keys := make([]string, 0, len(params))
	for k := range params {
		keys = append(keys, k)
	}

	for _, key := range keys {
		value := params[key]
		if value != "" {
			escaped := regexp.QuoteMeta(value)
			re := regexp.MustCompile("/" + escaped + "(?=/|$)")
			result = re.ReplaceAllString(result, "/:"+key)
		}
	}

	return result
}
