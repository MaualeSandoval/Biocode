// ==========================================
// SUPABASE CONFIGURATION
// ==========================================

const SUPABASE_URL = 'https://cxfysgcnowgtizbkhzvx.supabase.co';

const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_pCZgh0nxUZVmOnNWiS2ChQ_sTZuY8js';

const INSTITUTIONAL_DOMAIN = 'clases.edu.sv';

const supabaseConfigured = Boolean(
    SUPABASE_URL &&
    SUPABASE_PUBLISHABLE_KEY
);

const supabaseClient =
    supabaseConfigured && window.supabase?.createClient
        ? window.supabase.createClient(
            SUPABASE_URL,
            SUPABASE_PUBLISHABLE_KEY
        )
        : null;