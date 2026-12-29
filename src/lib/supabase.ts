import { createClient } from '@supabase/supabase-js';
import { auth } from './firebase.ts';

const DEFAULT_SUPABASE_URL = 'https://ajxvqgiqsnuyunhovgyl.supabase.co';
const DEFAULT_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_qFjtB7DDvyRuOwS2xf7fkQ_9nY9g8gf';

export const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined) || DEFAULT_SUPABASE_URL;
export const SUPABASE_PUBLISHABLE_KEY =
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) || DEFAULT_SUPABASE_PUBLISHABLE_KEY;

/**
 * Supabase browser client initialized with the project's public publishable key.
 * Forwards the signed-in Firebase ID token so Supabase Third-Party Auth RLS
 * policies (`auth.jwt() ->> 'sub'`) enforce strict owner/admin isolation.
 */
export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  accessToken: async () => {
    const currentUser = auth.currentUser;
    if (!currentUser) return null;
    try {
      return await currentUser.getIdToken();
    } catch {
      return null;
    }
  },
});
