// Any address the app does not know (a mistyped or old link) goes to the
// start page, which leads to sign-in or the jobs.
import { Redirect } from 'expo-router';

export default function NotFound() {
  return <Redirect href="/" />;
}
