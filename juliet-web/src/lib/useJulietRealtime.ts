import { useEffect } from 'react';
import { supabase } from './supabase';
import { juliet } from './juliet-mood';

// Read-only: only listens. RLS still scopes every row to the signed-in user.
export function useJulietRealtime() {
  useEffect(() => {
    const ch = supabase
      .channel('juliet-cc')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'decisions' },
          (p: any) => {
            juliet.decision();
            // Only a genuinely-actionable urgent decision (pending + high) gets the
            // proactive guide travel — never one that's already resolved.
            if (p.new?.urgency === 'high' && p.new?.status === 'pending' && p.new?.id) {
              juliet.signalUrgent({ kind: 'decision', id: p.new.id });
            }
          })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'decisions' },
          (p: any) => { if (p.new?.status === 'resolved') juliet.approved(); })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'readiness_flags' },
          (p: any) => {
            if (String(p.new?.level ?? '').toUpperCase() === 'RED') {
              const st = String(p.new?.status ?? '');
              // Only summon her to a flag that still needs a human — never one that
              // already arrives acknowledged/closed.
              if (['open', 'escalated', 'unacknowledged'].includes(st)) {
                juliet.redFlag();
                if (p.new?.id) juliet.signalUrgent({ kind: 'readiness', id: p.new.id });
              }
            }
          })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'opportunities' },
          () => juliet.opportunity())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, []);
}
