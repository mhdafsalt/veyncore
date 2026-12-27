import { Router } from 'express';
import { register, login, getMe } from '../controllers/auth.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { authLimiter, authProfileLimiter } from '../utils/rateLimiters.js';

const router = Router();

// Public routes (Rate-limited)
router.post('/register', authLimiter, register);
router.post('/login', authLimiter, login);

// Protected routes
router.get('/me', authProfileLimiter, authenticate, getMe);

export default router;
