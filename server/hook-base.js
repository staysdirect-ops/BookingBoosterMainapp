'use strict';
// Where outside services send their webhooks. On Supabase that is the function's own address, not booking-booster.co.uk:
// the web host's bot check sometimes answers a service with a "Security Verification" page (it turned Channex away for
// weeks), and a payment that never arrives leaves a host who paid switched off. supabase/adapter.js lets only the
// signed webhook paths in directly, and each one still checks its own signature or secret.
module.exports = cfg => (cfg.serverless && cfg.supabaseUrl ? cfg.supabaseUrl.replace(/\/$/, '') + '/functions/v1/bb' : cfg.baseUrl);
