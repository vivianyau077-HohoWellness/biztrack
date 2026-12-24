import { redirect } from 'next/navigation'

// Orders module retired — the business runs on Lark, not the internal order store.
// This page now redirects to Home. (Folder kept only because the file can't be deleted
// from the build environment; safe to delete the `orders` folder manually.)
export default function OrdersRetired() {
  redirect('/dashboard')
}
