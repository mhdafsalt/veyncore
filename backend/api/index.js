import mongoose from 'mongoose';
import app from '../app.js';
import connectDB from '../config/db.js';

/**
 * Vercel Serverless Function entry point
 * Reuses existing warm Mongoose connection and lets non-DB routes skip cold DB waits
 */
export default async function handler(req, res) {
  const url = String(req?.url || '');
  const isLightweightRoute =
    req?.method === 'OPTIONS' ||
    url === '/' ||
    url.startsWith('/api/health') ||
    url.startsWith('/health');

  if (!isLightweightRoute && mongoose.connection.readyState !== 1) {
    try {
      await connectDB();
    } catch (err) {
      // Connection errors are caught and surfaced clearly by app's DB gating middleware
    }
  }
  return app(req, res);
}
