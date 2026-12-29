import { createClient } from "@supabase/supabase-js";

type BarbershopRow = {
  id: string;
  slug: string;
  name: string;
  city: string | null;
  neighborhood: string | null;
  timezone: string;
  is_active: boolean;
  created_at: string;
};

type ServiceRow = {
  id: string;
  barbershop_id: string;
  name: string;
  duration_minutes: number;
  price_cents: number;
  sort_order: number;
  is_active: boolean;
  created_at: string;
};

type Database = {
  public: {
    Tables: {
      barbershops: {
        Row: BarbershopRow;
        Insert: BarbershopRow;
        Update: Partial<BarbershopRow>;
        Relationships: [];
      };
      services: {
        Row: ServiceRow;
        Insert: ServiceRow;
        Update: Partial<ServiceRow>;
        Relationships: [
          {
            foreignKeyName: "services_barbershop_id_fkey";
            columns: ["barbershop_id"];
            isOneToOne: false;
            referencedRelation: "barbershops";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export const supabase =
  url && publishableKey
    ? createClient<Database>(url, publishableKey, {
        auth: {
          autoRefreshToken: false,
          detectSessionInUrl: false,
          persistSession: false,
        },
      })
    : null;
