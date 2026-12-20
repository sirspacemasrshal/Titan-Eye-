import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { db } from '@/db/powersync';
import { demoProfiles } from '@/lib/profiles';
import { sendStates, type Sql } from '@/transfer/bundle';
import { Banner } from './components';
import { Glyph, kit } from './FieldKit';
import { colors } from './theme';

/** Jobs on this device that were never sent, or changed since they were sent or received. */
function useUnsentCount(): number | null {
  const [count, setCount] = useState<number | null>(null);
  useFocusEffect(
    useCallback(() => {
      let active = true;
      sendStates(db as unknown as Sql)
        .then((s) => {
          if (active) setCount([...s.values()].filter((j) => j.state === 'never' || j.state === 'changed').length);
        })
        .catch(() => undefined);
      return () => {
        active = false;
      };
    }, []),
  );
  return count;
}

/** Reminds the user that work stays on this device until it is sent in a job file. */
export function WorkBanner() {
  const router = useRouter();
  const unsent = useUnsentCount();
  return (
    <View style={{ gap: 8 }}>
      {demoProfiles ? <Banner tone="warn">Demo logins: this build is for trying the app, not for real jobs.</Banner> : null}
      {unsent ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/transfer')}
          style={({ pressed }) => [kit.inline, { gap: 6, minHeight: 32 }, pressed && { opacity: 0.7 }]}
        >
          <Glyph name="transfer" size={17} color={colors.damaged} />
          <Text style={{ fontSize: 13, fontWeight: '700', color: colors.damaged, flex: 1 }}>
            {unsent} job{unsent === 1 ? '' : 's'} not sent yet (saved only on this device) · Send
          </Text>
        </Pressable>
      ) : (
        <View style={[kit.inline, { gap: 6 }]}>
          <Glyph name="check" size={17} color={colors.present} />
          <Text style={{ fontSize: 13, fontWeight: '600', color: colors.present }}>
            {unsent === 0 ? 'All jobs sent · work is saved on this device' : 'All work is saved on this device'}
          </Text>
        </View>
      )}
    </View>
  );
}
