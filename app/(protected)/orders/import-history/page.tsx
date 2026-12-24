import { redirect } from 'next/navigation'

// Orders module retired — redirects to Home. Safe to delete the `orders` folder manually.
export default function ImportHistoryRetired() {
  redirect('/dashboard')
}
