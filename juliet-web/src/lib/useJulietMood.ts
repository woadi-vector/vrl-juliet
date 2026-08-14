import { useEffect, useState } from 'react';
import { juliet, type MoodState } from './juliet-mood';
export function useJulietMood(): MoodState {
  const [s, setS] = useState<MoodState>(juliet.get());
  useEffect(() => juliet.subscribe(setS), []);
  return s;
}
