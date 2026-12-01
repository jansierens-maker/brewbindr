import { supabase } from './supabaseClient';
import { AdminBrewery, Brewery, BreweryDeletion, BreweryRole, Invitation } from '../types';

export const breweryService = {
  /** All breweries (app admin only, checked in the database) */
  async listAllBreweries(): Promise<AdminBrewery[]> {
    if (!supabase) return [];
    const { data, error } = await supabase.rpc('admin_breweries');
    if (error) throw error;
    return (data ?? []).map((b: AdminBrewery) => ({ ...b, member_count: Number(b.member_count), recipe_count: Number(b.recipe_count), brew_count: Number(b.brew_count) }));
  },

  /** Delete a brewery, its members' accounts and everything under it; approved public items stay (app admin only) */
  async deleteBrewery(id: string, confirmName: string): Promise<BreweryDeletion> {
    if (!supabase) throw new Error('Supabase not configured');
    const { data, error } = await supabase.rpc('admin_delete_brewery', { p_brewery_id: id, p_confirm_name: confirmName });
    if (error) throw error;
    return data as BreweryDeletion;
  },

  /** Photos per brewery and their limit (app admin only); empty before the photos migration */
  async photoUsage(): Promise<Record<string, { count: number; bytes: number; limit: number }>> {
    if (!supabase) return {};
    const { data, error } = await supabase.rpc('admin_photo_usage');
    if (error) return {};
    const out: Record<string, { count: number; bytes: number; limit: number }> = {};
    for (const r of (data ?? []) as { brewery_id: string; photo_count: number; photo_bytes: number; photo_limit: number }[]) {
      out[r.brewery_id] = { count: Number(r.photo_count), bytes: Number(r.photo_bytes), limit: Number(r.photo_limit) };
    }
    return out;
  },

  /** Change a brewery's photo limit (app admin only) */
  async setPhotoLimit(id: string, limit: number) {
    if (!supabase) return;
    const { error } = await supabase.rpc('admin_set_photo_limit', { p_brewery: id, p_limit: limit });
    if (error) throw error;
  },

  async getBrewery(id: string): Promise<Brewery | null> {
    if (!supabase) return null;
    const { data, error } = await supabase
      .from('breweries')
      .select('*')
      .eq('id', id)
      .single();
    if (error) return null;
    return data;
  },

  async createBrewery(name: string): Promise<Brewery | null> {
    if (!supabase) return null;
    const { data, error } = await supabase
      .from('breweries')
      .insert({ name })
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  async updateBrewery(id: string, name: string) {
    if (!supabase) return;
    const { error } = await supabase
      .from('breweries')
      .update({ name })
      .eq('id', id);
    if (error) throw error;
  },

  /** Days before a package's best-before date that the stock warns (brewery admin) */
  async setExpiryWarningDays(id: string, days: number) {
    if (!supabase) return;
    const { error } = await supabase.from('breweries').update({ expiry_warning_days: days }).eq('id', id);
    if (error) throw error;
  },

  async getMembers(breweryId: string) {
    if (!supabase) return [];
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('brewery_id', breweryId);
    if (error) return [];

    // Only what the team screens need (display_name may not exist on older databases)
    return (data || []).map((m: any) => ({
      id: m.id as string,
      email: m.email as string | undefined,
      brewery_role: m.brewery_role as string | undefined,
      display_name: (m.display_name ?? null) as string | null,
    }));
  },

  async removeMember(userId: string) {
    if (!supabase) return;
    // Server-side function checks that the caller is admin of the same brewery
    const { error } = await supabase.rpc('remove_brewery_member', { member_id: userId });
    if (error) throw error;
  },

  async generateInvitation(breweryId: string, role: BreweryRole, email?: string): Promise<Invitation | null> {
    if (!supabase) return null;
    // 8 characters from an unambiguous alphabet (no 0/O, 1/I/L), cryptographically random
    const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    const bytes = crypto.getRandomValues(new Uint8Array(8));
    const code = Array.from(bytes, b => alphabet[b % alphabet.length]).join('');
    const { data, error } = await supabase
      .from('invitations')
      .insert({
        brewery_id: breweryId,
        role,
        email,
        code,
        expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
      })
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  async sendInviteEmail(invitationId: string) {
    if (!supabase) return;
    const { data: { session } } = await supabase.auth.getSession();
    const res = await fetch('/api/send-invite', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
      },
      body: JSON.stringify({ invitationId }),
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      // code: invite_resend_limit or invite_daily_limit when a limit was reached
      throw Object.assign(new Error(errData.error || 'Failed to send email'), { code: errData.code as string | undefined });
    }
  },

  async getInvitations(breweryId: string): Promise<Invitation[]> {
    if (!supabase) return [];
    const { data, error } = await supabase
      .from('invitations')
      .select('*')
      .eq('brewery_id', breweryId);
    if (error) return [];
    return data;
  },

  async deleteInvitation(id: string) {
    if (!supabase) return;
    const { error } = await supabase
      .from('invitations')
      .delete()
      .eq('id', id);
    if (error) throw error;
  },

  async joinBrewery(code: string, _userId?: string) {
    if (!supabase) return;
    // Server-side function validates the code and updates the caller's own profile
    const { data, error } = await supabase.rpc('join_brewery', { invite_code: code });
    if (error) throw new Error(error.message || 'Invalid or expired invitation code');
    return data as string;
  }
};
