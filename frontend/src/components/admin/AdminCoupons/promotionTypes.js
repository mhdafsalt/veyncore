import {
  FiDollarSign,
  FiGift,
  FiPackage,
  FiPercent,
  FiShoppingBag,
  FiShoppingCart,
  FiSliders,
  FiTag,
  FiTrendingDown,
  FiTruck,
} from 'react-icons/fi';

/**
 * Primary Promotion Types organized around real e-commerce capabilities
 * supported end-to-end by VEYNCORE's promotion engine & checkout.
 */
export const PROMOTION_TYPES = [
  {
    value: 'percentage',
    label: 'Percentage Discount',
    title: 'Percentage Discount',
    description: 'Percentage off storewide or selected categories and products.',
    example: '15% OFF · UP TO 40%',
    Icon: FiPercent,
  },
  {
    value: 'fixed',
    label: 'Fixed Amount Discount',
    title: 'Fixed Amount Discount',
    description: 'Flat INR reduction on qualifying orders, categories, or products.',
    example: '₹200 OFF · UP TO ₹500',
    Icon: FiDollarSign,
  },
  {
    value: 'free_shipping',
    label: 'Free Shipping',
    title: 'Free Shipping',
    description: 'Waive delivery charges for eligible regions and minimum orders.',
    example: 'FREE SHIPPING',
    Icon: FiTruck,
  },
  {
    value: 'bogo',
    label: 'Buy X Get Y',
    title: 'Buy X Get Y',
    description: 'Reward extra items free or discounted when buying qualifying quantities.',
    example: 'BUY 2 GET 1 FREE',
    Icon: FiPackage,
  },
  {
    value: 'tiered',
    label: 'Tiered Savings',
    title: 'Tiered Savings',
    description: 'Unlock higher savings as cart quantity or spend increases.',
    example: 'Buy 2 – 10%, Buy 3 – 20%',
    Icon: FiTrendingDown,
  },
  {
    value: 'custom',
    label: 'Custom Promotion',
    title: 'Custom Promotion',
    description: 'Configurable campaign poster with optional discount or perk rules.',
    example: 'Custom poster & rule',
    Icon: FiSliders,
  },
];

/**
 * Full list including legacy targeted types so existing MongoDB records edit cleanly.
 */
export const ALL_PROMOTION_TYPE_OPTIONS = [
  ...PROMOTION_TYPES,
  {
    value: 'category',
    label: 'Category Discount (Targeted)',
    title: 'Category Discount',
    description: 'Apply discounts to selected collections or categories.',
    example: 'VEYN-SELECTS – 15% OFF',
    Icon: FiTag,
  },
  {
    value: 'product',
    label: 'Product Discount (Targeted)',
    title: 'Product Discount',
    description: 'Apply discounts to selected products only.',
    example: 'Selected products – 20% OFF',
    Icon: FiShoppingBag,
  },
  {
    value: 'cart_value',
    label: 'Cart Minimum Discount',
    title: 'Cart Discount',
    description: 'Offer savings when the cart reaches a minimum value.',
    example: '₹250 OFF above ₹2,000',
    Icon: FiShoppingCart,
  },
  {
    value: 'first_order',
    label: 'First Order Welcome Offer',
    title: 'Welcome Offer',
    description: 'Give a special discount to first-time customers.',
    example: '10% OFF first order',
    Icon: FiGift,
  },
];
