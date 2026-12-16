// src/app/guards/auth.guard.ts
import { inject } from '@angular/core';
import { Router, CanActivateFn } from '@angular/router';
import { jwtDecode } from 'jwt-decode';
import { tokenStore } from '../utils/token-store';

interface JwtPayload {
  exp: number;
}

// Helper function to check for token expiration
const isTokenExpired = (token: string): boolean => {
  try {
    const decoded = jwtDecode<JwtPayload>(token);
    return new Date(decoded.exp * 1000) < new Date();
  } catch {
    return true; // Treat a malformed token as expired
  }
};

export const authGuard: CanActivateFn = (route, state) => {
  // Use inject() to get dependencies inside the functional guard
  const router = inject(Router);

  console.log('Functional AuthGuard executing for route:', state.url);

  const token = tokenStore.getAccess();
  const userType = localStorage.getItem('userType'); // e.g., 'candidate', 'admin', 'recruiter'
  // We treat the string 'true' as boolean true
  const isSuperUser = localStorage.getItem('isSuperUser') === 'true'; 

  console.log('Stored token:', token);
  console.log('Stored userType:', userType);

  const expectedRoles: string[] = route.data['roles'];
  const requiresSuperAdmin: boolean = route.data['requiresSuperAdmin'] || false;
  console.log('Expected roles for this route:', expectedRoles);

  // 1. Check if the user is logged in (access token exists in localStorage).
  // We allow access tokens through even if expired because the HTTP interceptor will
  // seamlessly refresh the token via the HttpOnly cookie on the first API call the route makes.
  if (!token) {
    console.log('No token found. User is not logged in.');

    let roleToRedirect = 'candidate'; // Default redirect
    if (expectedRoles && expectedRoles.length > 0) {
      roleToRedirect = expectedRoles[0] === 'recruiter' ? 'corporate' : expectedRoles[0];
    }

    console.log(`Redirecting to login page for role: login-${roleToRedirect} with returnUrl: ${state.url}`);
    router.navigate([`/login`], { queryParams: { returnUrl: state.url } });
    return false; // Block access
  }

  // 2. Check if the logged-in user has the correct role for the route
  if (expectedRoles && !expectedRoles.includes(userType)) {
    console.log(`Role mismatch: userType=${userType} is not in expected roles [${expectedRoles}]. Redirecting to user-specific home.`);

    // Redirect based on the user's actual role to prevent them from being stuck
    switch (userType) {
      case 'candidate':
        router.navigate(['/candidate-home']);
        break;
      case 'client':
        router.navigate(['/recruiter-workflow-requirement']);
        break;
      case 'recruiter':
      case 'admin': 
        // If an admin tries to access a non-admin page, send them to their default
        router.navigate(['/recruiter-workflow-candidate']); 
        break;
      default:
        router.navigate(['/']); // Redirect to a safe default page
        break;
    }
    return false; // Block access
  }

  // 3. Check Super Admin Privileges
  if (requiresSuperAdmin && !isSuperUser) {
    console.log('Access denied: Route requires Super Admin privileges.');
    // Redirect standard admin back to their workflow page
    router.navigate(['/recruiter-workflow-candidate']);
    return false;
  }

  console.log('All checks passed. Route access granted.');
  return true; // Grant access
};
