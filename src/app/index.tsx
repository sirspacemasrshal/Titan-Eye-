import { StyleSheet, Text, View } from 'react-native';

// Phase 1 placeholder. Technician (Android) and management (web) screens
// arrive in Phases 2 and 3; see docs/decisions.md.
export default function Index() {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Titan Eye+ Chair Unit Service</Text>
      <Text>Phase 1: database schema only.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 },
  title: { fontSize: 20, fontWeight: '600' },
});
