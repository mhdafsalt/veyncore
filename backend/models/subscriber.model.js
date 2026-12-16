import mongoose from 'mongoose';

const subscriberSchema = new mongoose.Schema(
  {
    phoneNumber: {
      type: String,
      required: true,
      trim: true,
    },
    countryCode: {
      type: String,
      required: true,
      trim: true,
      default: '+91',
    },
    consent: {
      type: Boolean,
      default: true,
    },
    subscribedAt: {
      type: Date,
      default: Date.now,
    },
    status: {
      type: String,
      enum: ['active', 'unsubscribed'],
      default: 'active',
    },
  },
  {
    timestamps: true,
  }
);

// Prevent duplicate subscriptions at the database level
subscriberSchema.index({ phoneNumber: 1 }, { unique: true });
// Optimize filtered and sorted paginated queries in Admin Dashboard
subscriberSchema.index({ status: 1, subscribedAt: -1 });
subscriberSchema.index({ subscribedAt: -1 });

const Subscriber =
  mongoose.models.Subscriber || mongoose.model('Subscriber', subscriberSchema);

export default Subscriber;
