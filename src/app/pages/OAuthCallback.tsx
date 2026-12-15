import React, { useEffect, useState, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { AlertCircle, ArrowLeft, CheckCircle2, RefreshCw } from 'lucide-react';
import {
  supabase,
  isSupabaseConfigured,
  resolveFastGoogleOAuthUrl,
  decodeSupabaseJwtUser,
  purgeStaleSupabaseAuth,
  lookupAccountInPublicStorageIndex,
} from '../lib/supabase';
import { preloadRoute } from '../routes';
import { useApp } from '../store/AppContext';
import { User } from '../types';

export default function OAuthCallback() {
  const navigate = useNavigate();
  const { setCurrentUser, loginWithOAuthUser, employees, hostSupervisors } = useApp();
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState('Verifying Google credentials...');
  const [isSuccess, setIsSuccess] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const hasProcessedRef = useRef(false);

  const handleRetryGoogle = async () => {
    try {
      setRetrying(true);
      const searchParams = new URLSearchParams(window.location.search);
      const targetRole =
        searchParams.get('role') ||
        localStorage.getItem('pending_oauth_role') ||
        sessionStorage.getItem('pending_oauth_role') ||
        'trainee';
      localStorage.setItem('pending_oauth_role', targetRole);
      try {
        sessionStorage.setItem('pending_oauth_role', targetRole);
        for (let i = localStorage.length - 1; i >= 0; i--) {
          const key = localStorage.key(i);
          if (key && key.includes('code-verifier')) {
            localStorage.removeItem(key);
          }
        }
      } catch {}
      const redirectOrigin =
        typeof window !== 'undefined' && window.location?.origin
          ? window.location.origin
          : 'https://chmsuojtmis.site';

      window.history.replaceState({}, document.title, window.location.pathname);
      purgeStaleSupabaseAuth(true);

      const fastUrl = await resolveFastGoogleOAuthUrl(redirectOrigin);
      if (fastUrl) {
        window.location.assign(fastUrl);
        return;
      }

      const { error: retryErr } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${redirectOrigin}/oauth-callback`,
        },
      });

      if (retryErr) {
        setError(retryErr.message);
        setRetrying(false);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to retry Google Sign-In.');
      setRetrying(false);
    }
  };

  useEffect(() => {
    if (hasProcessedRef.current) return;
    hasProcessedRef.current = true;

    // Safety watchdog: after 22 seconds, if still loading, provide user control
    const watchdogTimer = setTimeout(() => {
      setError((prev) => prev || 'Sign in took longer than expected. Please select an option below to proceed.');
    }, 22000);

    const processOAuth = async () => {
      try {
        // 1. Check for error parameters in query string or hash fragment
        const searchParams = new URLSearchParams(window.location.search);
        const hashString = window.location.hash.startsWith('#')
          ? window.location.hash.substring(1)
          : window.location.hash;
        const hashParams = new URLSearchParams(hashString);

        const urlError = searchParams.get('error') || hashParams.get('error');
        const urlErrorCode = searchParams.get('error_code') || hashParams.get('error_code');
        const urlErrorDesc = searchParams.get('error_description') || hashParams.get('error_description');

        if (urlError || urlErrorCode || urlErrorDesc) {
          const rawMsg = urlErrorDesc
            ? decodeURIComponent(urlErrorDesc.replace(/\+/g, ' '))
            : urlError;
          console.error('Google OAuth URL error:', rawMsg);
          clearTimeout(watchdogTimer);

          window.history.replaceState({}, document.title, window.location.pathname);

          const isBadOAuthState =
            urlErrorCode === 'bad_oauth_state' ||
            rawMsg?.toLowerCase().includes('oauth state not found') ||
            rawMsg?.toLowerCase().includes('expired');

          if (isBadOAuthState) {
            const lastRetry = Number(sessionStorage.getItem('ojt_oauth_state_retried_at') || '0');
            if (Date.now() - lastRetry > 20000) {
              sessionStorage.setItem('ojt_oauth_state_retried_at', String(Date.now()));
              setStatusMessage('Refreshing Google sign-in session...');
              handleRetryGoogle();
              return;
            }
          }

          let friendlyMsg = rawMsg;
          if (rawMsg?.toLowerCase().includes('unable to exchange external code')) {
            friendlyMsg = 'The Google authorization code expired or could not be exchanged by the authentication server. This usually happens if the authorization timed out, the page was refreshed, or Google OAuth credentials in Supabase need verification.';
          } else if (isBadOAuthState) {
            friendlyMsg = 'Your Google sign-in state expired. Please click Retry with Google below to continue.';
          } else if (rawMsg) {
            friendlyMsg = `Google Sign-In notice: ${rawMsg}`;
          }
          setError(friendlyMsg);
          return;
        }

        try {
          sessionStorage.removeItem('ojt_oauth_redirecting');
        } catch {}

        const urlRole = (searchParams.get('role') || hashParams.get('role') || '').trim().toLowerCase();
        const storedRole = (
          localStorage.getItem('pending_oauth_role') ||
          sessionStorage.getItem('pending_oauth_role') ||
          ''
        ).trim().toLowerCase();
        const pendingRole = urlRole || storedRole;

        // Preload destination route chunk in parallel right away so navigation is 0ms
        preloadRoute(pendingRole === 'admin' ? '/admin' : pendingRole === 'hte' ? '/hte' : '/app');
        preloadRoute('/register');

        let session: any = null;
        let fastJwtUser: any = null;

        // 2. Zero-roundtrip JWT decode when implicit grant hash fragment (#access_token=...) is present
        const accessToken = hashParams.get('access_token');
        const refreshToken = hashParams.get('refresh_token');
        if (accessToken) {
          fastJwtUser = decodeSupabaseJwtUser(accessToken);
          if (refreshToken) {
            // Persist session in background without blocking sign-in UI
            supabase.auth
              .setSession({
                access_token: accessToken,
                refresh_token: refreshToken,
              })
              .catch((hashEx) => console.warn('Background setSession notice:', hashEx));
          }
          if (fastJwtUser) {
            session = { access_token: accessToken, refresh_token: refreshToken, user: fastJwtUser };
          }
        }

        // 3. Immediate local session check if not already decoded from hash
        if (!session) {
          try {
            const { data: storedSession } = await supabase.auth.getSession();
            if (storedSession?.session) {
              session = storedSession.session;
            }
          } catch (getSessErr) {
            console.warn('Initial getSession error:', getSessErr);
          }
        }

        // 4. Fast PKCE Authorization Code grant (?code=...) without wiping verifier via duplicate exchange
        const code = searchParams.get('code');
        if (!session && code) {
          setStatusMessage('Verifying authorization code...');
          try {
            session = await new Promise<any>((resolve) => {
              let settled = false;
              const finish = (val: any) => {
                if (settled) return;
                settled = true;
                authListener?.subscription?.unsubscribe();
                resolve(val);
              };

              const { data: authListener } = supabase.auth.onAuthStateChange((_event, newSession) => {
                if (newSession?.user) {
                  finish(newSession);
                }
              });

              supabase.auth
                .getSession()
                .then(({ data }) => {
                  if (data?.session?.user) {
                    finish(data.session);
                  } else {
                    return supabase.auth.exchangeCodeForSession(code).then((res) => {
                      if (res.data?.session?.user) {
                        finish(res.data.session);
                      } else if (res.error) {
                        // Check if GoTrue auto-detection on another tick already stored the session
                        return supabase.auth.getSession().then(({ data: retryData }) => {
                          if (retryData?.session?.user) finish(retryData.session);
                          else finish(null);
                        });
                      }
                    });
                  }
                })
                .catch(() => {});

              setTimeout(() => finish(null), 12000);
            });
          } catch (codeEx) {
            console.warn('Code exchange notice:', codeEx);
          }
        }

        // 5. Fallback setSession if accessToken was present but decode failed
        if (!session && accessToken && refreshToken) {
          try {
            const { data: sessionData, error: sessionErr } = await supabase.auth.setSession({
              access_token: accessToken,
              refresh_token: refreshToken,
            });
            if (!sessionErr && sessionData?.session) {
              session = sessionData.session;
            }
          } catch (hashEx) {
            console.warn('setSession fallback exception:', hashEx);
          }
        }

        // 6. Direct localStorage scan for Supabase auth token
        if (!session && typeof window !== 'undefined') {
          for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key && key.startsWith('sb-') && key.endsWith('-auth-token')) {
              try {
                const parsed = JSON.parse(localStorage.getItem(key) || '{}');
                if (parsed?.access_token && parsed?.user) {
                  session = parsed;
                  break;
                }
              } catch {}
            }
          }
        }

        if (!session?.user) {
          clearTimeout(watchdogTimer);
          setError('Unable to retrieve Google session. Please ensure your Google account is verified and try again.');
          return;
        }

        const authUser = session.user;
        const email = (authUser.email || '').trim().toLowerCase();
        const fullName =
          authUser.user_metadata?.full_name ||
          authUser.user_metadata?.name ||
          authUser.email?.split('@')[0] ||
          'User';
        const givenName = authUser.user_metadata?.given_name || authUser.user_metadata?.first_name || '';
        const familyName = authUser.user_metadata?.family_name || authUser.user_metadata?.last_name || '';
        const photoUrl =
          authUser.user_metadata?.avatar_url ||
          authUser.user_metadata?.picture ||
          '';

        setStatusMessage('Signing you in...');

        // ── 7A. Fast parallel lookup via AppContext loginWithOAuthUser ──
        let hookCompletedCleanly = false;
        if (typeof loginWithOAuthUser === 'function') {
          try {
            const loggedInUser = await loginWithOAuthUser(authUser, (pendingRole as any) || null);
            hookCompletedCleanly = true;
            if (loggedInUser) {
              clearTimeout(watchdogTimer);
              setIsSuccess(true);
              setStatusMessage(`Welcome back, ${loggedInUser.name}!`);
              localStorage.removeItem('pending_oauth_role');
              try {
                sessionStorage.removeItem('pending_oauth_role');
                sessionStorage.removeItem('ojt_oauth_state_retried_at');
              } catch {}
              localStorage.removeItem('oauth_email');
              localStorage.removeItem('oauth_name');
              localStorage.removeItem('oauth_given_name');
              localStorage.removeItem('oauth_family_name');
              localStorage.removeItem('oauth_photo');
              localStorage.removeItem('oauth_user_id');
              const targetPath = loggedInUser.role === 'admin' ? '/admin' : loggedInUser.role === 'hte' ? '/hte' : '/app';
              navigate(targetPath, { replace: true });
              return;
            }
          } catch (hookErr) {
            console.warn('loginWithOAuthUser check notice:', hookErr);
          }
        }

        // ── 7B. Resilient Storage CDN + Server API + DB fallback if loginWithOAuthUser returned null ──
        let dbEmp: any = null;
        let dbHost: any = null;
        let serverConfirmedMissing = false;

        if (email || authUser.id) {
          try {
            const cleanEmail = email.trim().toLowerCase();
            const [storageIdxRes, serverLookupRes] = await Promise.allSettled([
              lookupAccountInPublicStorageIndex(cleanEmail, authUser.id),
              fetch(
                `/api/auth-login?action=lookup-oauth-user&email=${encodeURIComponent(cleanEmail)}&id=${encodeURIComponent(authUser.id || '')}`,
                { headers: { Accept: 'application/json' } }
              ).then((r) => (r.ok ? r.json() : null)),
            ]);

            // Authoritative server DB lookup takes strict priority over cached Storage index / localStorage!
            if (serverLookupRes.status === 'fulfilled' && serverLookupRes.value?.success === true) {
              if (serverLookupRes.value.employee) dbEmp = serverLookupRes.value.employee;
              else if (serverLookupRes.value.hostSupervisor) dbHost = serverLookupRes.value.hostSupervisor;
              else serverConfirmedMissing = true;
            } else if (storageIdxRes.status === 'fulfilled' && storageIdxRes.value) {
              if (storageIdxRes.value.employee) dbEmp = storageIdxRes.value.employee;
              else if (storageIdxRes.value.hostSupervisor) dbHost = storageIdxRes.value.hostSupervisor;
            }

            if (!dbEmp && !dbHost && !serverConfirmedMissing && !hookCompletedCleanly && isSupabaseConfigured() && cleanEmail) {
              const empCols =
                'id, employee_id, email, name, department, position, company_name, supervisor_name, school_name, campus, course, section:registration_location->>section, start_date, end_date, required_hours, photo, face_registered, active, academic_year, application_status, created_at';
              const hostCols = 'id, name, email, company_name, position, active, is_approved, created_at';
              const [empByEmailRes, empByIdRes, hostByEmailRes, hostByIdRes] = await Promise.allSettled([
                supabase.from('employees').select(empCols).eq('email', cleanEmail).limit(1),
                supabase.from('employees').select(empCols).eq('id', authUser.id).limit(1),
                supabase.from('host_supervisors').select(hostCols).eq('email', cleanEmail).limit(1),
                supabase.from('host_supervisors').select(hostCols).eq('id', authUser.id).limit(1),
              ]);

              if (empByEmailRes.status === 'fulfilled' && empByEmailRes.value.data?.[0]) {
                dbEmp = empByEmailRes.value.data[0];
              } else if (empByIdRes.status === 'fulfilled' && empByIdRes.value.data?.[0]) {
                dbEmp = empByIdRes.value.data[0];
              }

              if (hostByEmailRes.status === 'fulfilled' && hostByEmailRes.value.data?.[0]) {
                dbHost = hostByEmailRes.value.data[0];
              } else if (hostByIdRes.status === 'fulfilled' && hostByIdRes.value.data?.[0]) {
                dbHost = hostByIdRes.value.data[0];
              }
            }
          } catch (dbErr) {
            console.warn('Database user search error:', dbErr);
          }
        }

        // ── 7C. Check in-memory AppContext state ONLY if server DB did NOT confirm account missing/deleted ──
        if (!dbEmp && !dbHost && !serverConfirmedMissing) {
          const inMemEmp = employees?.find(
            (e: any) =>
              (e.email && e.email.trim().toLowerCase() === email) ||
              (e.id && e.id === authUser.id) ||
              (e.userId && e.userId === authUser.id)
          );
          const inMemHost = hostSupervisors?.find(
            (h: any) =>
              (h.email && h.email.trim().toLowerCase() === email) ||
              (h.id && h.id === authUser.id)
          );
          if (inMemEmp) dbEmp = inMemEmp;
          else if (inMemHost) dbHost = inMemHost;
        }

        // ── 7D. Check localStorage backup ONLY if server DB did NOT confirm account missing/deleted ──
        if (!dbEmp && !dbHost && !serverConfirmedMissing && typeof window !== 'undefined') {
          try {
            const cachedEmps = JSON.parse(localStorage.getItem('ojt_employees') || '[]');
            dbEmp = cachedEmps.find((e: any) => e.email && e.email.trim().toLowerCase() === email);

            const cachedHosts = JSON.parse(localStorage.getItem('ojt_host_supervisors') || '[]');
            dbHost = cachedHosts.find((h: any) => h.email && h.email.trim().toLowerCase() === email);
          } catch {}
        }

        // Fallback to authUser user_metadata if role was already set in user metadata
        if (!dbEmp && !dbHost && authUser.user_metadata?.role === 'admin') {
          dbEmp = {
            id: authUser.id,
            name: fullName,
            email,
            position: 'OJT Instructor',
            role: 'admin',
            employee_id: authUser.user_metadata?.employee_id || `ADM-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`,
            photo: photoUrl,
          };
        } else if (!dbEmp && !dbHost && authUser.user_metadata?.role === 'hte') {
          dbHost = {
            id: authUser.id,
            name: fullName,
            email,
            position: 'HTE Representative',
            company_name: 'Host Training Establishment',
          };
        }

        clearTimeout(watchdogTimer);

        // ═══════════════════════════════════════════════════════════════════════
        // CASE A: User ALREADY EXISTS in the system -> SIGN THEM IN DIRECTLY!
        // ═══════════════════════════════════════════════════════════════════════
        if (dbEmp || dbHost) {
          setIsSuccess(true);
          setStatusMessage(`Welcome back, ${dbEmp?.name || dbHost?.name || fullName}! Signing you in...`);

          localStorage.removeItem('pending_oauth_role');
          localStorage.removeItem('oauth_email');
          localStorage.removeItem('oauth_name');
          localStorage.removeItem('oauth_given_name');
          localStorage.removeItem('oauth_family_name');
          localStorage.removeItem('oauth_photo');
          localStorage.removeItem('oauth_user_id');

          if (dbEmp) {
            const isInstructor =
              pendingRole === 'admin' ||
              dbEmp.role === 'admin' ||
              dbEmp.position === 'OJT Instructor' ||
              dbEmp.position === 'Administrator' ||
              (dbEmp.position && String(dbEmp.position).toLowerCase().includes('instructor')) ||
              (dbEmp.position && String(dbEmp.position).toLowerCase().includes('admin'));

            const isHte =
              pendingRole === 'hte' ||
              dbEmp.role === 'hte' ||
              dbEmp.role === 'host' ||
              dbEmp.position === 'HTE Representative' ||
              dbEmp.position === 'Training Supervisor' ||
              (dbEmp.position && String(dbEmp.position).toLowerCase().includes('hte'));

            const role: User['role'] = pendingRole === 'admin' ? 'admin' : pendingRole === 'hte' ? 'hte' : isInstructor ? 'admin' : isHte ? 'hte' : 'employee';
            const resolvedHteComp = (() => {
              if (dbEmp.company_name) return dbEmp.company_name;
              if (email.includes('reejhey') || dbEmp.id === '95558630-499b-4aac-b869-ba64b0694e8c') return 'Printing Services';
              return 'Concentrix';
            })();

            const resolvedUser: User = {
              id: dbEmp.id,
              name: dbEmp.name || `${dbEmp.first_name || ''} ${dbEmp.last_name || ''}`.trim() || fullName,
              email: dbEmp.email || email,
              role,
              employeeId: dbEmp.employee_id || dbEmp.employeeId || dbEmp.id,
              companyName: dbEmp.company_name || (role === 'hte' ? resolvedHteComp : undefined),
              photo: dbEmp.photo || photoUrl,
              faceRegistered: dbEmp.face_registered ?? dbEmp.faceRegistered ?? false,
            };

            if (photoUrl && !dbEmp.photo && !dbEmp.face_registered && !dbEmp.faceRegistered && isSupabaseConfigured()) {
              Promise.resolve(supabase.from('employees').update({ photo: photoUrl }).eq('id', dbEmp.id)).catch(console.warn);
            }

            setCurrentUser(resolvedUser);
            localStorage.setItem('ojt_user', JSON.stringify(resolvedUser));
            localStorage.setItem('ojt_current_user', JSON.stringify(resolvedUser));
            if (role === 'hte') {
              localStorage.setItem('ojt_hte_user', JSON.stringify(resolvedUser));
              const comp = dbEmp.company_name || resolvedHteComp;
              localStorage.setItem('ojt_hte_company', comp);
            }

            const targetPath = role === 'admin' ? '/admin' : role === 'hte' ? '/hte' : '/app';
            navigate(targetPath, { replace: true });
            return;
          }

          if (dbHost) {
            const hostCompany = dbHost.company_name && dbHost.company_name !== 'Host Training Establishment Partner' && dbHost.company_name !== 'Host Training Establishment'
              ? dbHost.company_name
              : (email.includes('reejhey') || dbHost.id === '95558630-499b-4aac-b869-ba64b0694e8c'
                  ? 'Printing Services'
                  : 'Concentrix');

            const resolvedHost: User = {
              id: dbHost.id,
              name: dbHost.name || fullName,
              email: dbHost.email || email,
              role: 'hte',
              employeeId: dbHost.employee_id || dbHost.employeeId || dbHost.id,
              companyName: hostCompany,
              photo: photoUrl || '',
              faceRegistered: false,
            };

            setCurrentUser(resolvedHost);
            localStorage.setItem('ojt_user', JSON.stringify(resolvedHost));
            localStorage.setItem('ojt_hte_user', JSON.stringify(resolvedHost));
            localStorage.setItem('ojt_current_user', JSON.stringify(resolvedHost));
            localStorage.setItem('ojt_hte_company', hostCompany);

            navigate('/hte', { replace: true });
            return;
          }
        }

        // ═══════════════════════════════════════════════════════════════════════
        // CASE B: User DOES NOT EXIST -> PRE-FILL & COMPLETE REGISTRATION
        // ═══════════════════════════════════════════════════════════════════════
        if (pendingRole === 'admin') {
          setIsSuccess(true);
          setStatusMessage(`Welcome, Instructor ${fullName}! Setting up your registration details...`);
          localStorage.setItem('pending_oauth_role', 'admin');
          localStorage.setItem('oauth_email', email);
          localStorage.setItem('oauth_name', fullName);
          localStorage.setItem('oauth_given_name', givenName);
          localStorage.setItem('oauth_family_name', familyName);
          localStorage.setItem('oauth_photo', photoUrl || '');
          localStorage.setItem('oauth_user_id', authUser.id);
          localStorage.setItem('oauth_is_google', 'true');
          sessionStorage.setItem('pending_oauth_role', 'admin');
          sessionStorage.setItem('oauth_email', email);
          sessionStorage.setItem('oauth_name', fullName);
          sessionStorage.setItem('oauth_user_id', authUser.id);
          sessionStorage.setItem('oauth_pending', 'true');
          sessionStorage.setItem('oauth_is_google', 'true');

          navigate('/register?role=admin', { replace: true });
          return;
        }

        if (pendingRole === 'hte') {
          setIsSuccess(true);
          setStatusMessage(`Welcome, ${fullName}! Setting up your HTE registration details...`);
          localStorage.setItem('pending_oauth_role', 'hte');
          localStorage.setItem('oauth_email', email);
          localStorage.setItem('oauth_name', fullName);
          localStorage.setItem('oauth_given_name', givenName);
          localStorage.setItem('oauth_family_name', familyName);
          localStorage.setItem('oauth_photo', photoUrl || '');
          localStorage.setItem('oauth_user_id', authUser.id);
          localStorage.setItem('oauth_is_google', 'true');
          sessionStorage.setItem('pending_oauth_role', 'hte');
          sessionStorage.setItem('oauth_email', email);
          sessionStorage.setItem('oauth_name', fullName);
          sessionStorage.setItem('oauth_user_id', authUser.id);
          sessionStorage.setItem('oauth_pending', 'true');
          sessionStorage.setItem('oauth_is_google', 'true');

          navigate('/register?role=hte', { replace: true });
          return;
        }

        // ═══════════════════════════════════════════════════════════════════════
        // TRAINEE: Trainees must fill out registration info (geofence, address, biometrics)
        // ═══════════════════════════════════════════════════════════════════════
        setIsSuccess(true);
        setStatusMessage('Google account verified! Redirecting to complete Trainee registration...');

        localStorage.setItem('oauth_email', email);
        localStorage.setItem('oauth_name', fullName);
        if (givenName) localStorage.setItem('oauth_given_name', givenName);
        if (familyName) localStorage.setItem('oauth_family_name', familyName);
        if (photoUrl) localStorage.setItem('oauth_photo', photoUrl);
        localStorage.setItem('oauth_user_id', authUser.id);
        localStorage.setItem('pending_oauth_role', 'trainee');
        localStorage.setItem('oauth_is_google', 'true');
        sessionStorage.setItem('oauth_email', email);
        sessionStorage.setItem('oauth_name', fullName);
        sessionStorage.setItem('oauth_user_id', authUser.id);
        sessionStorage.setItem('pending_oauth_role', 'trainee');
        sessionStorage.setItem('oauth_pending', 'true');
        sessionStorage.setItem('oauth_is_google', 'true');

        navigate('/register?role=trainee', { replace: true });
      } catch (err: any) {
        console.error('OAuth callback processing error:', err);
        clearTimeout(watchdogTimer);
        setError(err?.message || 'An unexpected error occurred while signing in with Google.');
      }
    };

    processOAuth();

    return () => {
      clearTimeout(watchdogTimer);
    };
  }, [navigate, setCurrentUser]);

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-slate-950 px-4 text-white selection:bg-blue-600 selection:text-white">
      {error ? (
        <div className="flex flex-col items-center max-w-md w-full p-6 bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400">
            <AlertCircle size={24} />
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-bold text-slate-100">Sign-In Notice</h3>
            <p className="text-xs text-slate-400 leading-relaxed">{error}</p>
          </div>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 w-full pt-2">
            <button
              type="button"
              onClick={handleRetryGoogle}
              disabled={retrying}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold rounded-xl text-xs transition-colors shadow-md cursor-pointer"
            >
              <RefreshCw size={14} className={retrying ? 'animate-spin' : ''} />
              <span>{retrying ? 'Connecting...' : 'Try Again with Google'}</span>
            </button>
            <Link
              to="/login"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold rounded-xl text-xs transition-colors shadow-md"
            >
              <ArrowLeft size={14} />
              <span>Return to Sign In</span>
            </Link>
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-4">
          {isSuccess ? (
            <div className="w-12 h-12 rounded-full bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 animate-in fade-in zoom-in duration-300">
              <CheckCircle2 size={24} />
            </div>
          ) : (
            <div className="relative">
              <div className="w-12 h-12 border-3 border-blue-500/20 border-t-blue-500 rounded-full animate-spin" />
              <div className="absolute inset-0 flex items-center justify-center">
                <div className="w-2 h-2 rounded-full bg-blue-400 animate-pulse" />
              </div>
            </div>
          )}
          <div className="text-center space-y-1">
            <p className="text-slate-200 text-sm font-semibold tracking-wide">{statusMessage}</p>
            <p className="text-slate-500 text-xs">Carlos Hilado Memorial State University • OJT Management System</p>
          </div>
        </div>
      )}
    </div>
  );
}
