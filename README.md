# RIDERS — Supabase-connected Flutter starter

This is the first implementation foundation for RIDERS (Maldives motorcycle rental marketplace).

## Included
- Flutter project structure
- Supabase client initialization using the project URL and public publishable key supplied in chat
- Email/password sign-up and sign-in screen
- Starter home screen with renter/owner mode switch
- SQL migration for profiles, motorcycle listings, bookings, and row-level security
- Setup notes

## Requirements
- Flutter SDK (stable)
- Android Studio / Android SDK or Xcode for iOS
- Supabase project

## Run
1. Install Flutter and verify with `flutter doctor`.
2. From this folder run `flutter pub get`.
3. Run `flutter run`.

The Supabase publishable key is intended for client apps. Never place a `service_role` or secret key in a mobile app.
Before public launch, review and test every RLS policy and add server-side booking/availability validation.
