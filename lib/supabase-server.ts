import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";

export async function createServerSupabase() {
  return createClient(await cookies());
}
