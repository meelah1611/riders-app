import 'package:flutter/material.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});
  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  bool ownerMode = false;

  @override
  Widget build(BuildContext context) {
    final user = Supabase.instance.client.auth.currentUser;
    return Scaffold(
      appBar: AppBar(
        title: const Text('RIDERS', style: TextStyle(fontWeight: FontWeight.w900, letterSpacing: 2)),
        actions: [IconButton(
          tooltip: 'Sign out',
          onPressed: () => Supabase.instance.client.auth.signOut(),
          icon: const Icon(Icons.logout),
        )],
      ),
      body: ListView(padding: const EdgeInsets.all(20), children: [
        Text('Hello, ${user?.email ?? 'Rider'}', style: const TextStyle(fontSize: 22, fontWeight: FontWeight.bold)),
        const SizedBox(height: 20),
        SegmentedButton<bool>(
          segments: const [
            ButtonSegment(value: false, label: Text('Renter'), icon: Icon(Icons.search)),
            ButtonSegment(value: true, label: Text('Owner'), icon: Icon(Icons.two_wheeler)),
          ],
          selected: {ownerMode},
          onSelectionChanged: (v) => setState(() => ownerMode = v.first),
        ),
        const SizedBox(height: 24),
        Text(ownerMode ? 'Owner mode' : 'Find a motorcycle',
          style: const TextStyle(fontSize: 26, fontWeight: FontWeight.bold)),
        const SizedBox(height: 8),
        Text(ownerMode
          ? 'Your motorcycle listings and booking requests will appear here.'
          : 'Browse approved motorcycles across the Maldives. Search and booking screens are the next implementation stage.',
          style: const TextStyle(color: Colors.white70, height: 1.5)),
        const SizedBox(height: 22),
        Card(child: Padding(
          padding: const EdgeInsets.all(18),
          child: Row(children: [
            const Icon(Icons.construction, color: Color(0xFFFFC928), size: 30),
            const SizedBox(width: 14),
            Expanded(child: Text(ownerMode
              ? 'Owner listing workflow is being built next.'
              : 'Bike discovery and booking workflow is being built next.')),
          ]),
        )),
      ]),
    );
  }
}
