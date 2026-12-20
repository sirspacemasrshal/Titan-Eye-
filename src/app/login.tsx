import { Redirect } from 'expo-router';
import { useState } from 'react';

import { ServiceHero } from '@/ui/FieldKit';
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
      <ServiceHero />
      <Card style={{ gap: 18 }}>
        <Title>Welcome back</Title>
        <Body muted>Sign in to manage your service jobs. Once signed in, you can work offline.</Body>
        <Field
          label="Email address"
          placeholder="you@company.com"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          autoComplete="email"
        />
        <Field
          label="Password"
          placeholder="Enter your password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="password"
        />
        {error ? <Banner tone="error">{error}</Banner> : null}
        <Button title="Sign in" onPress={submit} busy={busy} disabled={!email || !password} />
      </Card>
    </Screen>
  );
}
