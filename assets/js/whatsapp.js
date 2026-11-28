/**
 * TEEFOLK — Central WhatsApp Enquiry Helper
 * ---------------------------------------------------------------------------
 * Builds properly URL-encoded `wa.me` links using the business WhatsApp number
 * configured in `config.js`. Never invents a phone number.
 */

import { TEEFOLK_CONFIG } from './config.js';

/**
 * Strips any accidental non-digit characters from the configured WhatsApp number.
 * @returns {string}
 */
export function getConfiguredWhatsAppNumber() {
  return String(TEEFOLK_CONFIG.contact.whatsappNumber || '').replace(/\D/g, '');
}

/**
 * Builds the pre-filled WhatsApp enquiry URL for a specific product.
 *
 * @param {{
 *   productName: string,
 *   productId: string,
 *   categoryName: string,
 *   productUrl?: string
 * }} params
 * @returns {string | null} Returns null if WhatsApp number is not configured yet.
 */
export function buildWhatsAppEnquiryUrl({ productName, productId, categoryName, productUrl }) {
  const phone = getConfiguredWhatsAppNumber();
  if (!phone) {
    return null;
  }

  const resolvedUrl = productUrl || window.location.href;
  const messageLines = [
    `Hello TEEFOLK, I would like to enquire about this design:`,
    ``,
    `Product: ${productName}`,
    `Product ID: ${productId}`,
    `Category: ${categoryName}`,
    `Link: ${resolvedUrl}`,
  ];

  const encodedMessage = encodeURIComponent(messageLines.join('\n'));
  return `https://wa.me/${phone}?text=${encodedMessage}`;
}

/**
 * Builds a general WhatsApp contact URL for footer / About page links.
 * @returns {string | null}
 */
export function buildGeneralWhatsAppUrl() {
  const phone = getConfiguredWhatsAppNumber();
  if (!phone) {
    return null;
  }

  const encodedMessage = encodeURIComponent('Hello TEEFOLK, I have a catalogue enquiry.');
  return `https://wa.me/${phone}?text=${encodedMessage}`;
}

