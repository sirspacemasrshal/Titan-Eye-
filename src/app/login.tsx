import { Redirect } from 'expo-router';
import { useState } from 'react';

import { useAuth } from '@/lib/auth';
import { demoProfiles, me } from '@/lib/profiles';
import { ServiceHero } from '@/ui/FieldKit';
import { Banner, Body, Button, Card, Field, Screen, Title } from '@/ui/components';

const ROLE_LABEL = { service_engineer: 'Technician', admin_engineer: 'Admin / Technician', admin: 'Admin' } as const;

export default function Login() {
  const { session, signIn } = useAuth();
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (session) return <Redirect href="/" />;

  const submit = async () => {
    setBusy(true);
    setError(null);
    const message = await signIn(loginId, password);
    setBusy(false);
    if (message) setError(message);
  };

  return (
    <Screen>
      <ServiceHero />
      <Card style={{ gap: 18 }}>
        <Title>Welcome back</Title>
        <Body muted>
          {me ? `${ROLE_LABEL[me.role]} app. ` : ''}Sign in once; after that the app works without internet.
        </Body>
        {demoProfiles ? (
          <Banner tone="warn">Demo logins: this build is not for real use. Real logins are added before release.</Banner>
        ) : null}
        <Field
          label="ID"
          placeholder="Enter your ID"
          value={loginId}
          onChangeText={setLoginId}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username"
        />
        <Field
          label="Password"
          placeholder="Enter your password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="password"
          onSubmitEditing={submit}
        />
        {error ? <Banner tone="error">{error}</Banner> : null}
        <Button title="Sign in" onPress={submit} busy={busy} disabled={!loginId || !password} />
      </Card>
    </Screen>
  );
}
