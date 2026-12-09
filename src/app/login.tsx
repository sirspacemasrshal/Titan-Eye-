import { Redirect } from 'expo-router';
import { useState } from 'react';

import { useAuth } from '@/lib/auth';
import { Banner, Body, Button, Card, Field, Screen, Title } from '@/ui/components';

export default function Login() {
  const { session, signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (session) return <Redirect href="/" />;

  const submit = async () => {
    setBusy(true);
    setError(null);
    const message = await signIn(email, password);
    setBusy(false);
    if (message) setError(message);
  };

  return (
    <Screen>
      <Card>
        <Title>Titan Eye+ Chair Unit Service</Title>
        <Body muted>Sign in once while online. After that the app works without a signal.</Body>
        <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
        <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" />
        {error ? <Banner tone="error">{error}</Banner> : null}
        <Button title="Sign in" onPress={submit} busy={busy} disabled={!email || !password} />
      </Card>
    </Screen>
  );
}
