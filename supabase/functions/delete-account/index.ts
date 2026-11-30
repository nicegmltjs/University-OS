import { createClient } from 'npm:@supabase/supabase-js@2.119.2';
import { deletionHandler } from './handler.mjs';

Deno.serve(deletionHandler({ createClient, env: (name: string) => Deno.env.get(name) }));
