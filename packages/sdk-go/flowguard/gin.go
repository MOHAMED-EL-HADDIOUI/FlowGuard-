package flowguard

import (
	"bytes"
	"encoding/json"
	"io"
	"time"

	"github.com/gin-gonic/gin"
)

// GinMiddleware creates a Gin middleware
func GinMiddleware(client *Client) gin.HandlerFunc {
	return func(c *gin.Context) {
		// Skip ignored paths
		if client.shouldIgnore(c.Request.URL.Path) {
			c.Next()
			return
		}

		startTime := time.Now()

		// Capture request body
		var requestBody interface{}
		if c.Request.Body != nil && c.Request.Body != http.NoBody {
			bodyBytes, err := io.ReadAll(c.Request.Body)
			if err == nil && len(bodyBytes) > 0 {
				// Restore body for next handler
				c.Request.Body = io.NopCloser(bytes.NewReader(bodyBytes))
				// Try to parse as JSON
				json.Unmarshal(bodyBytes, &requestBody)
			}
		}

		// Process request
		c.Next()

		// Calculate latency
		latencyMs := time.Since(startTime).Milliseconds()

		// Capture response body from gin
		var responseBody interface{}
		// Gin doesn't easily allow capturing response body
		// For full capture, you'd need a custom ResponseWriter

		// Normalize path using Gin params
		path := NormalizePath(c.Request.URL.Path, c.Params)

		// Record the transaction
		client.Record(c.Request.Method, path, requestBody, responseBody, c.Writer.Status(), latencyMs)
	}
}
