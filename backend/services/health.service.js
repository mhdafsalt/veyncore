import { getDBStatus } from '../config/db.js';

/**
 * Health service - provides status information for health check endpoints without exposing internal DB/env details
 */
export const getHealthStatus = () => {
  return {
    success: true,
    message: 'Backend API is running',
    timestamp: new Date().toISOString(),
    database: getDBStatus(),
  };
};

export default {
  getHealthStatus,
};
