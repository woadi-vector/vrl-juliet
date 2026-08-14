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
            // Only truly urgent decisions get the proactive guide travel.
            if (p.new?.urgency === 'high' && p.new?.id) juliet.signalUrgent({ kind: 'decision', id: p.new.id });
          })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'decisions' },
          (p: any) => { if (p.new?.status === 'resolved') juliet.approved(); })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'readiness_flags' },
          (p: any) => {
            if (String(p.new?.level ?? '').toUpperCase() === 'RED') {
              juliet.redFlag();
              if (p.new?.id) juliet.signalUrgent({ kind: 'readiness', id: p.new.id });
            }
          })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'opportunities' },
          () => juliet.opportunity())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, []);
}
