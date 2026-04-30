/**
 * FlowGuard Express Example
 * 
 * Run with:
 * FLOWGUARD_API_KEY=fg_live_xxx FLOWGUARD_SERVICE_NAME=express-example node index.js
 */

import express from 'express';
import { flowguard } from '../src/index.js';

const app = express();
const PORT = process.env.PORT || 4000;

// Middleware to parse JSON bodies
app.use(express.json());

// FlowGuard middleware - just 1 line!
app.use(flowguard({
  apiKey: process.env.FLOWGUARD_API_KEY || 'fg_live_dev_test_key_12345678',
  service: process.env.FLOWGUARD_SERVICE_NAME || 'express-example',
  env: process.env.FLOWGUARD_ENV || 'development',
  debug: true,
  ignore: ['/health', '/favicon.ico'],
}));

// Sample endpoints
app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.get('/users/:id', (req, res) => {
  res.json({
    id: req.params.id,
    name: 'Alice Johnson',
    email: 'alice@example.com',
    role: 'admin',
    createdAt: new Date().toISOString(),
  });
});

app.post('/users', (req, res) => {
  const { name, email, role } = req.body;
  res.status(201).json({
    id: 'usr_' + Math.random().toString(36).substr(2, 9),
    name,
    email,
    role: role || 'user',
    createdAt: new Date().toISOString(),
  });
});

app.get('/orders/:orderId/items', (req, res) => {
  res.json({
    orderId: req.params.orderId,
    items: [
      { id: 'item_1', name: 'Widget', quantity: 2, price: 29.99 },
      { id: 'item_2', name: 'Gadget', quantity: 1, price: 49.99 },
    ],
    total: 109.97,
  });
});

app.post('/orders', (req, res) => {
  const { userId, items } = req.body;
  res.status(201).json({
    id: 'ord_' + Math.random().toString(36).substr(2, 9),
    userId,
    items,
    status: 'pending',
    createdAt: new Date().toISOString(),
  });
});

app.delete('/users/:id', (req, res) => {
  res.status(204).send();
});

app.put('/users/:id', (req, res) => {
  const { name, email, role } = req.body;
  res.json({
    id: req.params.id,
    name,
    email,
    role,
    updatedAt: new Date().toISOString(),
  });
});

// Error handling middleware
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error(err.stack);
  res.status(500).json({ error: 'Something went wrong!' });
});

app.listen(PORT, () => {
  console.log(`🚀 Express example server running on http://localhost:${PORT}`);
  console.log(`📊 FlowGuard is monitoring your API endpoints...`);
  console.log(`\nTry these endpoints:`);
  console.log(`  GET  http://localhost:${PORT}/users/123`);
  console.log(`  POST http://localhost:${PORT}/users`);
  console.log(`  GET  http://localhost:${PORT}/orders/abc123/items`);
  console.log(`  POST http://localhost:${PORT}/orders`);
});
