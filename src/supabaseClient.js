import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  console.warn('缺少 Supabase 環境變數，請檢查 .env 檔案（可參考 .env.example）。');
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey);
