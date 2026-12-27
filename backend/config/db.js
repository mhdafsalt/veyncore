import dns from 'node:dns';
import dnsPromises from 'node:dns/promises';
import dotenv from 'dotenv';
import path from 'node:path';
import mongoose from 'mongoose';

// Keep fallback DNS helper available if primary SRV lookup fails or Node c-ares defaulted to loopback
const hasLoopbackOnlyDns = () => {
  try {
    const servers = dns.getServers();
    return (
      !Array.isArray(servers) ||
      servers.length === 0 ||
      servers.every((s) => s === '127.0.0.1' || s === '::1')
    );
  } catch {
    return false;
  }
};

const applyFallbackDNS = () => {
  try {
    dns.setServers(['8.8.8.8', '1.1.1.1']);
  } catch (e) {
    // Ignored if not permitted by environment
  }
};

const shouldUseFallbackDnsForError = (err) => {
  const msg = String(err?.message || err?.code || '');
  return /querySrv|ECONNREFUSED|ENOTFOUND|ETIMEOUT|ESERVFAIL|EAI_AGAIN|MongoServerSelectionError/i.test(
    msg
  );
};

const extractSrvHostname = (uri = '') => {
  const match = String(uri || '').match(/^mongodb\+srv:\/\/(?:[^@]+@)?([^/?]+)/i);
  return match ? match[1].trim() : '';
};

const probeSrvDnsOrFallback = async (uri) => {
  if (hasLoopbackOnlyDns()) {
    applyFallbackDNS();
    return true;
  }
  const srvHost = extractSrvHostname(uri);
  if (!srvHost) return false;

  let timer;
  try {
    await Promise.race([
      dnsPromises.resolveSrv(`_mongodb._tcp.${srvHost}`),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('SRV_PROBE_ETIMEOUT')), 1200);
      }),
    ]);
    return false;
  } catch {
    applyFallbackDNS();
    return true;
  } finally {
    if (timer) clearTimeout(timer);
  }
};

dotenv.config();
dotenv.config({ path: path.resolve(process.cwd(), 'backend/.env') });

// Global connection and in-flight promise cache for Serverless runtimes (AWS Lambda / Vercel)
let cached = global.mongoose;

if (!cached) {
  cached = global.mongoose = { conn: null, promise: null, listenersBound: false };
}

const bindConnectionListeners = () => {
  if (cached.listenersBound) return;
  cached.listenersBound = true;

  mongoose.connection.on('disconnected', () => {
    cached.conn = null;
  });
  mongoose.connection.on('close', () => {
    cached.conn = null;
  });
  mongoose.connection.on('error', () => {
    if (mongoose.connection.readyState !== 1) {
      cached.conn = null;
    }
  });
};

/**
 * Connect to MongoDB Atlas using Mongoose with Serverless & Persistent Runtime Optimization
 */
export const connectDB = async () => {
  bindConnectionListeners();

  // 1. Return existing connection if readyState is 1 (connected)
  if (cached.conn && mongoose.connection.readyState === 1) {
    return cached.conn;
  }

  // 2. If connection is already in progress, await the existing promise safely
  if (cached.promise) {
    try {
      cached.conn = await cached.promise;
      if (mongoose.connection.readyState === 1) {
        return cached.conn;
      }
    } catch {
      cached.promise = null;
      cached.conn = null;
    }
  }

  const uri = process.env.MONGODB_URI;

  // 3. Verify connection string presence and placeholder status
  if (!uri || uri === 'your_mongodb_atlas_connection_string') {
    console.warn(
      '[Database Warning] MONGODB_URI is not configured or is set to placeholder in environment variables.\n' +
      'Please configure MONGODB_URI in your Vercel Project Settings (Settings -> Environment Variables).'
    );
    return null;
  }

  const isServerless = Boolean(
    process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.AWS_EXECUTION_ENV
  );

  // 4. Connection options tuned for serverless vs persistent Node runtime
  const opts = {
    dbName: 'veyncore',
    bufferCommands: false,
    serverSelectionTimeoutMS: 15000,
    connectTimeoutMS: 15000,
    maxPoolSize: isServerless ? 10 : 20,
    minPoolSize: isServerless ? 0 : 2,
    maxIdleTimeMS: isServerless ? 30000 : 60000,
    socketTimeoutMS: 45000,
    autoIndex: process.env.NODE_ENV !== 'production',
    family: 4,
  };

  const executeConnect = async () => {
    let usedFallbackDns = false;
    if (!isServerless && uri.startsWith('mongodb+srv://')) {
      usedFallbackDns = await probeSrvDnsOrFallback(uri);
    }

    try {
      return await mongoose.connect(uri, opts);
    } catch (error) {
      // Retry once with fallback public DNS on SRV/host DNS failures
      if (!usedFallbackDns && uri.startsWith('mongodb+srv://') && shouldUseFallbackDnsForError(error)) {
        console.warn('[Database] SRV/host DNS resolution failed. Retrying with fallback DNS...');
        applyFallbackDNS();
        return await mongoose.connect(uri, opts);
      }
      throw error;
    }
  };

  // 5. Create connection promise and cache it globally
  cached.promise = executeConnect()
    .then((mongooseInstance) => {
      cached.conn = mongooseInstance;
      console.log(
        `[Database] MongoDB Connected successfully: ${mongooseInstance.connection.host}/${mongooseInstance.connection.name}`
      );
      return mongooseInstance;
    })
    .catch((err) => {
      cached.promise = null; // Reset promise so subsequent requests can retry
      cached.conn = null;
      console.error(`[Database Error] Failed to connect to MongoDB: ${err.message}`);
      throw err;
    });

  try {
    cached.conn = await cached.promise;
    return cached.conn;
  } catch (error) {
    cached.promise = null;
    cached.conn = null;
    return null;
  }
};

/**
 * Helper to get current database connection state
 * 0: disconnected, 1: connected, 2: connecting, 3: disconnecting
 */
export const getDBStatus = () => {
  const states = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting',
  };
  return states[mongoose.connection.readyState] || 'unknown';
};

export default connectDB;
