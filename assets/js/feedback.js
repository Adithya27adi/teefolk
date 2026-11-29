/**
 * TEEFOLK — Customer Design Feedback Service (Supabase)
 * ---------------------------------------------------------------------------
 * Validates and submits anonymous design suggestions to `customer_feedback`.
 */

import { TEEFOLK_CONFIG } from './config.js';
import { isSupabaseConfigured } from './likes.js';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

/**
 * Uploads an optional reference image to Supabase Storage (`feedback-images`)
 * and returns its public URL.
 * @param {File} file
 * @param {string} baseUrl
 * @param {Record<string, string>} baseHeaders
 * @returns {Promise<string>}
 */
async function uploadFeedbackImage(file, baseUrl, baseHeaders) {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (JPG, PNG, WebP, or GIF).');
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error('Image must be 5 MB or smaller.');
  }

  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
  const uniqueName = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}.${ext || 'jpg'}`;
  const uploadUrl = `${baseUrl}/storage/v1/object/feedback-images/${uniqueName}`;

  const uploadRes = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      ...baseHeaders,
      'Content-Type': file.type || 'application/octet-stream',
      'x-upsert': 'false',
    },
    body: file,
  });

  if (!uploadRes.ok) {
    throw new Error(`Image upload failed (${uploadRes.status}). Make sure you ran the latest schema.sql.`);
  }

  return `${baseUrl}/storage/v1/object/public/feedback-images/${uniqueName}`;
}

/**
 * Submits customer design feedback (with optional WhatsApp number & image) to Supabase.
 * @param {{ feedback: string, whatsappNumber?: string, imageFile?: File | null }} payload
 * @returns {Promise<{ ok: boolean, message: string }>}
 */
export async function submitCustomerFeedback({ feedback, whatsappNumber = '', imageFile = null }) {
  const cleanFeedback = String(feedback || '').trim();
  const cleanPhone = String(whatsappNumber || '').trim();

  if (cleanFeedback.length < 3) {
    return {
      ok: false,
      message: 'Please describe the design or idea you would like to see (at least 3 characters).',
    };
  }

  if (cleanFeedback.length > 1000) {
    return {
      ok: false,
      message: 'Please keep your suggestion under 1,000 characters.',
    };
  }

  if (cleanPhone && cleanPhone.replace(/\D/g, '').length < 7) {
    return {
      ok: false,
      message: 'Please enter a valid WhatsApp number or leave it blank.',
    };
  }

  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      message: 'Feedback is not connected yet. Please configure Supabase in assets/js/config.js.',
    };
  }

  const { url, anonKey } = TEEFOLK_CONFIG.supabase;
  const key = anonKey.trim();
  const baseUrl = url.trim().replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');
  const endpoint = `${baseUrl}/rest/v1/customer_feedback`;

  const authHeaders = { apikey: key };
  if (key.startsWith('eyJ')) {
    authHeaders.Authorization = `Bearer ${key}`;
  }

  try {
    let imageUrl = null;
    if (imageFile) {
      imageUrl = await uploadFeedbackImage(imageFile, baseUrl, authHeaders);
    }

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        ...authHeaders,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify({
        feedback: cleanFeedback,
        whatsapp_number: cleanPhone || null,
        image_url: imageUrl,
      }),
    });

    if (!response.ok) {
      const errBody = await response.text().catch(() => '');
      throw new Error(`Supabase feedback error ${response.status}: ${errBody}`);
    }

    return {
      ok: true,
      message: 'Thank you — your design idea has been saved! We will review it for our next drop.',
    };
  } catch (error) {
    console.warn('[TEEFOLK] Feedback submission failed:', error);
    return {
      ok: false,
      message: error.message && error.message.includes('Image')
        ? error.message
        : 'Could not send your suggestion right now. Please check your connection and try again.',
    };
  }
}

