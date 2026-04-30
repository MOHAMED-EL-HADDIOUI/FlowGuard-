# FlowGuard Go SDK

> Automated API Contract Testing for Go - Drop a 1-line SDK. Never break consumers again.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Go Reference](https://pkg.go.dev/badge/github.com/flowguard/sdk-go.svg)](https://pkg.go.dev/github.com/flowguard/sdk-go)
[![Go Report Card](https://goreportcard.com/badge/github.com/flowguard/sdk-go)](https://goreportcard.com/report/github.com/flowguard/sdk-go)

## Installation

```bash
go get github.com/flowguard/sdk-go
```

Requires Go 1.21+.

## Quick Start

### net/http (Standard Library)

```go
package main

import (
    "net/http"
    "os"

    "github.com/flowguard/sdk-go/flowguard"
)

func main() {
    fg := flowguard.New(flowguard.Config{
        APIKey:  os.Getenv("FLOWGUARD_API_KEY"),
        Service: "my-service",
        Env:     os.Getenv("FLOWGUARD_ENV"),
    })
    defer fg.Shutdown(context.Background())

    mux := http.NewServeMux()
    mux.HandleFunc("/users/", handleUser)

    // Wrap with FlowGuard middleware
    http.ListenAndServe(":8080", flowguard.Middleware(fg)(mux))
}
```

### Gin

```go
package main

import (
    "github.com/gin-gonic/gin"
    "github.com/flowguard/sdk-go/flowguard"
)

func main() {
    r := gin.Default()

    fg := flowguard.New(flowguard.Config{
        APIKey:  os.Getenv("FLOWGUARD_API_KEY"),
        Service: "my-service",
    })
    defer fg.Shutdown(context.Background())

    r.Use(flowguard.GinMiddleware(fg))

    r.GET("/users/:id", getUser)
    r.Run(":8080")
}
```

### Echo

```go
package main

import (
    "github.com/labstack/echo/v4"
    "github.com/labstack/echo/v4/middleware"
    "github.com/flowguard/sdk-go/flowguard"
)

func main() {
    e := echo.New()

    fg := flowguard.New(flowguard.Config{
        APIKey:  os.Getenv("FLOWGUARD_API_KEY"),
        Service: "my-service",
    })
    defer fg.Shutdown(context.Background())

    // Use standard middleware pattern for Echo
    e.Use(func(next echo.HandlerFunc) echo.HandlerFunc {
        return func(c echo.Context) error {
            // Similar to Gin middleware
            return next(c)
        }
    })

    e.GET("/users/:id", getUser)
    e.Start(":8080")
}
```

## Configuration

```go
cfg := flowguard.Config{
    // Required
    APIKey:  "fg_live_xxxx",
    Service: "my-service",

    // Optional
    Env:           "production",                    // Default: "production"
    IngestURL:     "https://api.flowguard.dev/v1/ingest",
    BatchSize:     100,                             // Default: 100
    FlushInterval: 10 * time.Second,                // Default: 10s
    Timeout:       5 * time.Second,                 // Default: 5s
    Ignore:        []string{"/health", "/metrics"}, // Paths to skip
    PIIFields:     []string{"my_secret_field"},     // Additional PII fields
    Debug:         false,
}
```

## PII Handling

FlowGuard automatically redacts sensitive fields:

**Built-in redacted fields:**
- `password`, `secret`, `token`, `api_key`, `authorization`
- `ssn`, `credit_card`, `card_number`, `cvv`
- And more...

**Custom PII fields:**
```go
fg := flowguard.New(flowguard.Config{
    APIKey:    "fg_live_xxxx",
    Service:   "my-service",
    PIIFields: []string{"internal_secret", "user_pin"},
})
```

## Path Normalization

The SDK automatically normalizes paths using route parameters:
- `/users/123` → `/users/:id`
- `/orders/abc123/items` → `/orders/:order_id/items`

For Gin, this happens automatically. For net/http, you may need to call `NormalizePath` manually.

## Graceful Shutdown

```go
fg := flowguard.New(cfg)
defer fg.Shutdown(context.Background())
```

Or for explicit shutdown:

```go
ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
defer cancel()
fg.Shutdown(ctx)
```

## Performance

- **Non-blocking**: All network calls run in background goroutines
- **Batched**: Up to 100 snapshots per flush
- **Fail-open**: Never affects your application if FlowGuard is unavailable
- **Memory efficient**: ~2MB overhead for typical services
- **Zero allocations**: Uses sync.Pool for temporary buffers

## Struct Tag Schema Hints

The Go SDK can derive richer schemas from your response structs using struct tags:

```go
type UserResponse struct {
    ID    string `json:"id"`
    Name  string `json:"name"`
    Email string `json:"email" flowguard:"pii"`    // Mark as PII
    Role  string `json:"role" flowguard:"enum"`    // Hint this is an enum
    Age   int    `json:"age"`
}
```

## Manual Capture

For advanced use cases, you can capture manually:

```go
capture := fg.NewCapture(flowguard.CaptureInput{
    Method: "POST",
    Path:   "/orders",
})

// ... execute your handler ...

capture.Record(flowguard.CaptureResult{
    RequestBody:  reqBody,
    ResponseBody: respBody,
    StatusCode:   200,
})
```

## License

MIT © FlowGuard, Inc.
