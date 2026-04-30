package flowguard

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"time"
)

// Middleware creates an HTTP middleware for net/http
func Middleware(client *Client) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			// Skip ignored paths
			if client.shouldIgnore(r.URL.Path) {
				next.ServeHTTP(w, r)
				return
			}

			startTime := time.Now()

			// Capture request body
			var requestBody interface{}
			if r.Body != nil && r.Body != http.NoBody {
				bodyBytes, err := io.ReadAll(r.Body)
				if err == nil && len(bodyBytes) > 0 {
					// Restore body for next handler
					r.Body = io.NopCloser(bytes.NewReader(bodyBytes))
					// Try to parse as JSON
					json.Unmarshal(bodyBytes, &requestBody)
				}
			}

			// Wrap response writer to capture status code and body
			wrapped := &responseWriter{ResponseWriter: w, body: &bytes.Buffer{}}

			// Call next handler
			next.ServeHTTP(wrapped, r)

			// Calculate latency
			latencyMs := time.Since(startTime).Milliseconds()

			// Capture response body
			var responseBody interface{}
			if wrapped.body.Len() > 0 {
				json.Unmarshal(wrapped.body.Bytes(), &responseBody)
			}

			// Normalize path (basic implementation - would need route params for full support)
			path := r.URL.Path

			// Record the transaction
			client.Record(r.Method, path, requestBody, responseBody, wrapped.statusCode, latencyMs)
		})
	}
}

// responseWriter wraps http.ResponseWriter to capture status and body
type responseWriter struct {
	http.ResponseWriter
	body       *bytes.Buffer
	statusCode int
}

func (rw *responseWriter) WriteHeader(code int) {
	rw.statusCode = code
	rw.ResponseWriter.WriteHeader(code)
}

func (rw *responseWriter) Write(b []byte) (int, error) {
	rw.body.Write(b)
	return rw.ResponseWriter.Write(b)
}
