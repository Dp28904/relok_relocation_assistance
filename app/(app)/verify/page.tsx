import { redirect } from 'next/navigation';

/** ID verification now lives in the profile (launch cleanup). Old links land on that section. */
export default function VerifyPage() {
  redirect('/profile#verify');
}
