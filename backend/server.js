
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, '.env') });
dotenv.config();

// Keep fallback DNS resolution scoped inside config/db.js on SRV lookup failure

const { default: app } = await import('./app.js');
const { default: connectDB } = await import('./config/db.js');
const { publishDueScheduledProducts } = await import('./models/product.model.js');

const PORT = process.env.PORT || 5000;

await connectDB();

// Periodically publish due scheduled products in long-running Node runtimes
let schedulerTimer = null;
const isServerless = Boolean(
  process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.AWS_EXECUTION_ENV
);
if (!isServerless) {
  publishDueScheduledProducts().catch(() => {});
  schedulerTimer = setInterval(() => {
    publishDueScheduledProducts().catch(() => {});
  }, 30 * 1000);
  if (typeof schedulerTimer.unref === 'function') {
    schedulerTimer.unref();
  }
}

const server = app.listen(PORT, () => {
  console.log(`[Server] Backend server running on port ${PORT}`);
  console.log(`[Server] Health check available at: http://localhost:${PORT}/api/health`);
});

// Prevent upstream reverse-proxy 502s and TCP/TLS churn on persistent Node runtimes
server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;

process.on('unhandledRejection', (err) => {
  console.error(`[Process] Unhandled Rejection: ${err.message}`);
});

const gracefulShutdown = () => {
  console.log('[Server] Gracefully shutting down...');
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
  server.close(() => {
    console.log('[Server] HTTP server closed.');
    process.exit(0);
  });
};

process.on('SIGTERM', gracefulShutdown);
process.on('SIGINT', gracefulShutdown);
