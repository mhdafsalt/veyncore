import jwt from 'jsonwebtoken';
import User from '../models/user.model.js';
import {
  getSafeErrorMessage,
  logSecurityEvent,
  maskEmail,
} from '../utils/securityUtils.js';

/**
 * Get JWT Secret from environment variables with fail-safe validation.
 * Never falls back to hardcoded strings in source code.
 */
const getJwtSecret = () => {
  const secret = process.env.JWT_SECRET;
  if (!secret || String(secret).trim().length < 16) {
    throw new Error('JWT_SECRET environment variable must be configured securely.');
  }
  return secret;
};

const getJwtExpiresIn = () => {
  return process.env.JWT_EXPIRES_IN || '7d';
};

/**
 * Generate an HS256-pinned JWT token containing user ID and role
 */
const generateToken = (user) => {
  const secret = getJwtSecret();
  return jwt.sign(
    {
      id: String(user._id),
      role: user.role,
    },
    secret,
    {
      algorithm: 'HS256',
      expiresIn: getJwtExpiresIn(),
    }
  );
};

/**
 * POST /api/auth/register
 * Registers a new user with default role: "user"
 */
export const register = async (req, res) => {
  try {
    const {
      name,
      fullName,
      email,
      mobileNumber,
      phone,
      password,
      vipNotifications,
      subscribeNewsletter,
    } = req.body || {};

    // 1. Resolve and sanitize input fields strictly as strings (prevent NoSQL object injection)
    const rawName = name ?? fullName;
    if (
      (rawName !== undefined && typeof rawName !== 'string') ||
      (email !== undefined && typeof email !== 'string') ||
      (mobileNumber !== undefined && mobileNumber !== null && typeof mobileNumber !== 'string') ||
      (phone !== undefined && phone !== null && typeof phone !== 'string')
    ) {
      return res.status(400).json({
        success: false,
        message: 'Invalid registration field format.',
      });
    }
    const resolvedName = (rawName || '').trim();
    const resolvedEmail = (email || '').toLowerCase().trim();
    const resolvedMobile = (mobileNumber || phone || '').trim();
    const resolvedVip =
      typeof vipNotifications === 'boolean'
        ? vipNotifications
        : Boolean(subscribeNewsletter);

    // 2. Validate Full Name
    if (!resolvedName) {
      return res.status(400).json({
        success: false,
        message: 'Full Name is required.',
      });
    }

    // 3. Validate Email
    if (!resolvedEmail) {
      return res.status(400).json({
        success: false,
        message: 'Email address is required.',
      });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(resolvedEmail)) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid email address.',
      });
    }

    // 4. Validate Password
    if (!password || typeof password !== 'string') {
      return res.status(400).json({
        success: false,
        message: 'Password is required.',
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 6 characters long.',
      });
    }

    // 5. Prevent duplicate email registration
    const existingUser = await User.findOne({ email: resolvedEmail });
    if (existingUser) {
      return res.status(400).json({
        success: false,
        message: 'An account with this email address already exists. Please sign in.',
      });
    }

    // 6. Create user with STRICT role: "user" (Ignore any role sent by frontend)
    const newUser = new User({
      name: resolvedName,
      email: resolvedEmail,
      mobileNumber: resolvedMobile,
      password,
      role: 'user', // Enforce immutable role assignment
      vipNotifications: resolvedVip,
    });

    await newUser.save();

    // 7. Generate JWT token
    const token = generateToken(newUser);

    // 8. Return response
    return res.status(201).json({
      success: true,
      message: 'Account created successfully.',
      token,
      user: {
        id: newUser._id,
        name: newUser.name,
        email: newUser.email,
        mobileNumber: newUser.mobileNumber,
        role: newUser.role,
        vipNotifications: newUser.vipNotifications,
        createdAt: newUser.createdAt,
      },
    });
  } catch (error) {
    console.error('[Auth Error] Registration error:', error.message);
    return res.status(500).json({
      success: false,
      message: getSafeErrorMessage(error, 'Failed to create account. Please try again.'),
    });
  }
};

/**
 * POST /api/auth/login
 * Authenticates user via email & password and returns verified role
 */
export const login = async (req, res) => {
  try {
    const { email, password } = req.body || {};

    if (typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({
        success: false,
        message: 'Both email address and password must be valid strings.',
      });
    }

    const resolvedEmail = email.toLowerCase().trim();

    if (!resolvedEmail || !password) {
      return res.status(400).json({
        success: false,
        message: 'Both email address and password are required.',
      });
    }

    // Find user in MongoDB
    const user = await User.findOne({ email: resolvedEmail });
    if (!user) {
      logSecurityEvent('warn', 'LOGIN_FAILED_UNKNOWN_USER', req, { email: maskEmail(resolvedEmail) });
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
      });
    }

    if (user.isActive === false) {
      logSecurityEvent('warn', 'LOGIN_BLOCKED_DISABLED_USER', req, {
        userId: String(user._id),
        email: maskEmail(resolvedEmail),
      });
      return res.status(403).json({
        success: false,
        message: 'This account has been disabled. Please contact support.',
      });
    }

    // Verify hashed password
    const isPasswordValid = await user.comparePassword(password);
    if (!isPasswordValid) {
      logSecurityEvent('warn', 'LOGIN_FAILED_BAD_PASSWORD', req, {
        userId: String(user._id),
        email: maskEmail(resolvedEmail),
      });
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
      });
    }

    // Generate JWT token
    const token = generateToken(user);

    return res.status(200).json({
      success: true,
      message: 'Login successful.',
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        mobileNumber: user.mobileNumber,
        role: user.role,
        vipNotifications: user.vipNotifications,
        createdAt: user.createdAt,
      },
    });
  } catch (error) {
    console.error('[Auth Error] Login error:', error.message);
    return res.status(500).json({
      success: false,
      message: getSafeErrorMessage(error, 'Login failed due to a server error.'),
    });
  }
};

/**
 * GET /api/auth/me
 * Retrieves current authenticated user profile
 */
export const getMe = async (req, res) => {
  try {
    return res.status(200).json({
      success: true,
      user: {
        id: req.user._id,
        name: req.user.name,
        email: req.user.email,
        mobileNumber: req.user.mobileNumber,
        role: req.user.role,
        vipNotifications: req.user.vipNotifications,
        createdAt: req.user.createdAt,
      },
    });
  } catch (error) {
    console.error('[Auth Error] GetMe error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve user profile.',
    });
  }
};

export default {
  register,
  login,
  getMe,
};
