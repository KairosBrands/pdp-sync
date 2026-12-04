// Sign-in: Google, through Auth.js. Only people on the TEAM list get a session; anyone else lands back on /signin with
// "not on the team". No database: the session is a cookie signed with AUTH_SECRET.
import NextAuth from 'next-auth';
import Google from 'next-auth/providers/google';
import { parseTeam } from '../server/team.ts';

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [Google],
  pages: { signIn: '/signin', error: '/signin' },
  callbacks: {
    signIn: ({ profile }) => {
      const email = typeof profile?.email === 'string' ? profile.email.toLowerCase() : '';
      return profile?.email_verified === true && parseTeam(process.env.TEAM).some((m) => m.email === email);
    },
  },
});
