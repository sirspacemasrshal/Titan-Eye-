import { Text, View } from 'react-native';

import { demoProfiles } from '@/lib/profiles';
import { Banner } from './components';
import { Glyph, kit } from './FieldKit';
import { colors } from './theme';

/**
 * Reminds the user where their work is: on this device only, until exported.
 * (The export step and a "not exported yet" count come with job export.)
 */
export function WorkBanner() {
  if (demoProfiles) {
    return <Banner tone="warn">Demo logins: this build is for trying the app, not for real jobs.</Banner>;
  }
  return (
    <View style={[kit.inline, { gap: 6 }]}>
      <Glyph name="check" size={17} color={colors.present} />
      <Text style={{ fontSize: 13, fontWeight: '600', color: colors.present }}>All work is saved on this device</Text>
    </View>
  );
}
