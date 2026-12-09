import Product from '../../../models/product.model.js';
import { getColorVariants, getProductDisplaySizes } from '../../../utils/inventoryUtils.js';
import { WhatsappSession } from '../models/whatsappSession.model.js';
import { isValidIndianPincode } from '../validators/whatsapp.validator.js';
import {
  findPublicCatalogProducts,
  lookupCustomerOrderStatus,
  createWhatsappOrderFromSession,
  generatePaymentArtifactsForOrder,
  resolveEffectiveProductPrice,
} from './whatsapp-order.service.js';
import {
  sendWhatsappTextMessage,
  sendWhatsappInteractiveButtons,
  sendWhatsappImageMessage,
} from './whatsapp.service.js';

const formatInr = (amount) => `₹${Number(amount || 0).toLocaleString('en-IN')}`;

const parseVariantSelection = (text = '', product = null) => {
  const raw = String(text || '').trim();
  const colors = getColorVariants(product);
  let matchedColor = '';

  if (colors.length > 0) {
    const lower = raw.toLowerCase();
    const hit = colors.find((c) => lower.includes(String(c.name || '').trim().toLowerCase()));
    if (hit) matchedColor = hit.name;
    else if (colors.length === 1) matchedColor = colors[0].name;
  }

  const availableSizes = matchedColor
    ? getProductDisplaySizes(product, matchedColor)
    : getProductDisplaySizes(product);
  const tokens = raw.toUpperCase().split(/[\s,\/|-]+/).filter(Boolean);
  let matchedSize = '';

  if (availableSizes.includes('ONE SIZE')) {
    matchedSize = 'ONE SIZE';
  } else {
    for (const s of availableSizes) {
      if (tokens.includes(String(s).toUpperCase())) {
        matchedSize = s;
        break;
      }
    }
    if (!matchedSize && availableSizes.length === 1) {
      matchedSize = availableSizes[0];
    }
  }

  return { matchedColor, matchedSize, availableSizes, hasColors: colors.length > 0 };
};

const sendOrderPaymentReply = async (toPhone, order, artifacts, sessionOpts = {}) => {
  const item = order.items?.[0];
  const lines = [
    `*Order Created:* ${order.orderNumber}`,
    item
      ? `*Item:* ${item.title} (${item.colorName || item.color || 'Standard'} / ${item.size}) x${item.quantity}`
      : '',
    `*Order Total:* ${formatInr(order.totalAmount)}`,
    '',
  ].filter(Boolean);

  if (artifacts?.paymentLink?.paymentUrl) {
    lines.push(`*Pay via Razorpay Link:*\n${artifacts.paymentLink.paymentUrl}`);
  }
  lines.push('');
  lines.push('Complete payment using the secure Razorpay link above (expires in 30 mins). You will receive an instant confirmation once payment is captured.');

  if (artifacts?.qrCode?.qrImageUrl) {
    try {
      await sendWhatsappImageMessage(
        toPhone,
        artifacts.qrCode.qrImageUrl,
        `Scan UPI QR to pay ${formatInr(order.totalAmount)} for VEYNCORE order ${order.orderNumber}`
      );
    } catch {
      lines.push(`\n*UPI QR Image:* ${artifacts.qrCode.qrImageUrl}`);
    }
  }

  return sendWhatsappTextMessage(toPhone, lines.join('\n'), {
    previewUrl: true,
    ...sessionOpts,
  });
};

/**
 * Orchestrates incoming WhatsApp customer conversation state & safe responses.
 */
export const processIncomingWhatsappMessage = async (msg) => {
  const { phone10, whatsappTo, text, interactiveId, profileName, messageId, receivedAt } = msg;
  const input = String(text || '').trim();
  const cmd = (interactiveId || input).toLowerCase().trim();

  let session = await WhatsappSession.findOne({ phone: phone10 });
  if (!session) {
    session = new WhatsappSession({
      phone: phone10,
      whatsappId: whatsappTo,
      customerName: profileName || '',
      step: 'idle',
    });
  }
  session.lastCustomerMessageAt = receivedAt || new Date();
  session.expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const replyWindowOpts = { lastCustomerMessageAt: session.lastCustomerMessageAt };

  const saveSessionAndReply = async (replyText, buttons = null) => {
    await session.save();
    if (buttons && buttons.length > 0) {
      try {
        return await sendWhatsappInteractiveButtons(whatsappTo, replyText, buttons);
      } catch {
        return await sendWhatsappTextMessage(whatsappTo, replyText, replyWindowOpts);
      }
    }
    return await sendWhatsappTextMessage(whatsappTo, replyText, replyWindowOpts);
  };

  // Global reset / help / greeting commands
  if (/^(hi|hello|hey|hlo|start|menu|cancel|reset)$/.test(cmd)) {
    session.step = 'idle';
    session.selectedProductId = null;
    session.selectedColorName = '';
    session.selectedSize = '';
    return saveSessionAndReply(
      `Welcome to *VEYNCORE*${profileName ? `, ${profileName}` : ''}! How can we help you today?\n\nReply with a product name, or choose an option below:`,
      [
        { id: 'cmd_products', title: 'Browse Products' },
        { id: 'cmd_order_status', title: 'Order Status' },
        { id: 'cmd_help', title: 'Help' },
      ]
    );
  }

  if (cmd === 'help' || cmd === 'cmd_help') {
    return saveSessionAndReply(
      `*VEYNCORE WhatsApp Support*\n• Reply *Products* to view available drops\n• Share a *product name* or link to check price & buy\n• Reply *Order status* (or *VC-YYYYMMDD-XXXX*) to track an order\n• Reply *Payment* to get a Razorpay payment link for your latest unpaid order\n• Reply *Cancel* anytime to restart.`
    );
  }

  // Order status check
  const explicitOrderMatch = input.match(/VC-\d{8}-\d{4}/i);
  if (cmd === 'cmd_order_status' || /\border\s*status\b/i.test(input) || explicitOrderMatch) {
    const order = await lookupCustomerOrderStatus(phone10, explicitOrderMatch?.[0] || '');
    if (!order) {
      return saveSessionAndReply(
        'We could not find an active order linked to this WhatsApp number. Send *Products* to start shopping or verify your order reference (`VC-YYYYMMDD-XXXX`).'
      );
    }
    return saveSessionAndReply(
      `*Order Reference:* ${order.orderNumber}\n*Order Status:* ${order.status}\n*Payment Status:* ${order.paymentStatus}\n*Total:* ${formatInr(order.totalAmount)}${
        order.paymentStatus !== 'paid' && order.status !== 'cancelled'
          ? '\n\nReply *Payment* to receive a Razorpay payment link for this order.'
          : ''
      }`
    );
  }

  // Payment link request for latest unpaid order
  if (/^payment$|^pay$/i.test(cmd)) {
    const order = await lookupCustomerOrderStatus(phone10, '');
    if (!order) {
      return saveSessionAndReply('No unpaid order found for this number. Send *Products* to browse items.');
    }
    if (order.paymentStatus === 'paid') {
      return saveSessionAndReply(`Your order *${order.orderNumber}* is already paid. Thank you!`);
    }
    if (order.status === 'cancelled') {
      return saveSessionAndReply(`Order *${order.orderNumber}* has been cancelled. Reply *Products* to place a new order.`);
    }
    try {
      const artifacts = await generatePaymentArtifactsForOrder(order);
      await session.save();
      return await sendOrderPaymentReply(whatsappTo, order, artifacts, replyWindowOpts);
    } catch (payErr) {
      return saveSessionAndReply(
        `We could not generate the Razorpay payment link right now (${payErr.message}). Please try *Payment* again shortly.`
      );
    }
  }

  // Browse catalog or explicit "I want to buy"
  if (cmd === 'cmd_products' || /^products?$/i.test(cmd) || /^catalog$/i.test(cmd)) {
    const items = await findPublicCatalogProducts('', 5);
    session.step = 'awaiting_product';
    if (items.length === 0) {
      return saveSessionAndReply('No products are currently in stock right now. Please check back soon!');
    }
    const listText = items
      .map(
        (p, idx) =>
          `${idx + 1}. *${p.title}* — ${formatInr(p.price)} (${p.inStock ? 'In Stock' : 'Sold Out'})`
      )
      .join('\n');
    return saveSessionAndReply(
      `*Available VEYNCORE Products:*\n\n${listText}\n\nReply with the *product name* or product link to view details or buy.`
    );
  }

  if (/buy\s+a?\s*product|want\s+to\s+buy/i.test(input)) {
    session.step = 'awaiting_product';
    return saveSessionAndReply('Please share the *product name* or VEYNCORE product link you would like to order.');
  }

  // Handle active checkout steps first
  if (session.step === 'awaiting_variant' && session.selectedProductId) {
    const prod = await Product.findById(session.selectedProductId).lean();
    if (!prod) {
      session.step = 'awaiting_product';
      return saveSessionAndReply('Sorry, that product is no longer available. Please share another product name.');
    }
    const { matchedColor, matchedSize, availableSizes, hasColors } = parseVariantSelection(input, prod);
    if ((hasColors && !matchedColor) || !matchedSize) {
      const colorHint = hasColors
        ? `Colors: ${getColorVariants(prod).map((c) => c.name).join(', ')}\n`
        : '';
      return saveSessionAndReply(
        `Please reply with your choice:\n${colorHint}Sizes: ${availableSizes.join(', ')}\n(Example: ${
          hasColors ? `${getColorVariants(prod)[0]?.name || 'Black'} ` : ''
        }${availableSizes[0] || 'M'})`
      );
    }
    session.selectedColorName = matchedColor;
    session.selectedSize = matchedSize;
    session.selectedQuantity = 1;
    session.step = session.customerName && session.customerName.length >= 2 ? 'awaiting_address' : 'awaiting_name';
    return saveSessionAndReply(
      session.step === 'awaiting_address'
        ? `Selected *${prod.title}* (${[matchedColor, matchedSize].filter(Boolean).join(' / ')}).\nPlease enter your complete *delivery address* (House/Street/Landmark):`
        : `Selected *${prod.title}* (${[matchedColor, matchedSize].filter(Boolean).join(' / ')}).\nPlease enter your *full name* for delivery:`
    );
  }

  if (session.step === 'awaiting_name') {
    if (input.length < 2) {
      return saveSessionAndReply('Please enter your full name (at least 2 characters).');
    }
    session.customerName = input;
    session.step = 'awaiting_address';
    return saveSessionAndReply('Thanks! Now please enter your full *delivery address*:');
  }

  if (session.step === 'awaiting_address') {
    if (input.length < 5) {
      return saveSessionAndReply('Please provide a complete delivery address (at least 5 characters).');
    }
    session.addressLine = input;
    session.step = 'awaiting_pincode';
    return saveSessionAndReply('Please enter your 6-digit Indian *delivery pincode*:');
  }

  if (session.step === 'awaiting_pincode') {
    const cleanPin = input.replace(/\s/g, '');
    if (!isValidIndianPincode(cleanPin)) {
      return saveSessionAndReply('That does not look like a valid 6-digit Indian pincode. Please enter a 6-digit pincode (e.g. 682001):');
    }
    session.pincode = cleanPin;
    session.step = 'awaiting_confirm';
    const prod = await Product.findById(session.selectedProductId).lean();
    if (!prod) {
      session.step = 'idle';
      return saveSessionAndReply('Selected product is no longer available. Send *Products* to choose another.');
    }
    const unitPrice = await resolveEffectiveProductPrice(prod);
    const shippingFee = /^(67|68|69)/.test(cleanPin) ? 0 : 50;
    const total = unitPrice * (session.selectedQuantity || 1) + shippingFee;
    return saveSessionAndReply(
      `Please confirm your order details:\n\n*Product:* ${prod.title}\n*Variant:* ${[session.selectedColorName, session.selectedSize].filter(Boolean).join(' / ')}\n*Item Price:* ${formatInr(unitPrice)}\n*Shipping:* ${shippingFee === 0 ? 'FREE (Kerala)' : formatInr(shippingFee)}\n*Total Payable:* ${formatInr(total)}\n\n*Name:* ${session.customerName}\n*Address:* ${session.addressLine}, ${cleanPin}\n\nReply *CONFIRM* to create your order and receive your Razorpay payment link, or *Cancel* to abort.`,
      [
        { id: 'confirm_order_yes', title: 'CONFIRM' },
        { id: 'reset', title: 'Cancel' },
      ]
    );
  }

  if (session.step === 'awaiting_confirm') {
    if (cmd === 'confirm_order_yes' || /^confirm$/i.test(cmd) || /^yes$/i.test(cmd)) {
      try {
        const { order } = await createWhatsappOrderFromSession({
          productId: session.selectedProductId,
          colorName: session.selectedColorName,
          size: session.selectedSize,
          quantity: session.selectedQuantity || 1,
          customerName: session.customerName,
          phone10,
          addressLine: session.addressLine,
          pincode: session.pincode,
          whatsappMessageId: messageId,
        });
        session.lastOrderNumber = order.orderNumber;
        session.step = 'idle';

        try {
          const artifacts = await generatePaymentArtifactsForOrder(order);
          await session.save();
          return await sendOrderPaymentReply(whatsappTo, order, artifacts, replyWindowOpts);
        } catch (payErr) {
          return saveSessionAndReply(
            `Your order *${order.orderNumber}* (${formatInr(order.totalAmount)}) is created, but Razorpay payment link generation failed temporarily (${payErr.message}).\nReply *Payment* anytime to retry payment link generation.`
          );
        }
      } catch (orderErr) {
        session.step = 'idle';
        return saveSessionAndReply(
          `Unable to place your order: ${orderErr.message}\nReply *Products* to browse available items.`
        );
      }
    }
    return saveSessionAndReply('Reply *CONFIRM* to proceed with payment, or *Cancel* to start over.');
  }

  // Otherwise treat input as a product / price query
  const searchQuery = input.replace(/\b(price|cost|rate|how much|of|for)\b/gi, '').trim() || input;
  const matches = await findPublicCatalogProducts(searchQuery, 3);
  if (matches.length === 0) {
    return saveSessionAndReply(
      'We could not match that message to a VEYNCORE product or command.\nReply *Products* to browse catalog, *Order status* to track an order, or *Help*.'
    );
  }

  const chosen = matches[0];
  session.selectedProductId = chosen._id;
  session.selectedProductHandle = chosen.handle;
  session.selectedTitle = chosen.title;

  if (!chosen.inStock) {
    session.step = 'awaiting_product';
    return saveSessionAndReply(
      `*${chosen.title}* (${formatInr(chosen.price)}) is currently *Sold Out*.\nReply *Products* to see items currently in stock.`
    );
  }

  session.step = 'awaiting_variant';
  const variantPrompt = chosen.hasColorVariants
    ? `Available colors: *${chosen.colors.map((c) => `${c.name} (${c.sizes.join('/') || 'Out'})`).join(', ')}*`
    : `Available sizes: *${chosen.sizes.join(', ')}*`;

  return saveSessionAndReply(
    `*${chosen.title}*\n*Verified Price:* ${formatInr(chosen.price)}\n${variantPrompt}\n\nReply with the *${chosen.hasColorVariants ? 'color & size' : 'size'}* you want to buy (e.g. ${
      chosen.hasColorVariants
        ? `${chosen.colors[0]?.name || 'Black'} ${chosen.colors[0]?.sizes[0] || 'M'}`
        : chosen.sizes[0] || 'M'
    }).`
  );
};

export default { processIncomingWhatsappMessage };
