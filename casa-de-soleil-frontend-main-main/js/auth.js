
/**
 * auth.js — Supabase Authentication
 * Casa De Soleil Portal
 */

import { supabase } from './supabaseClient.js';
import {
  SessionManager,
  Roles,
  ROLE_HOME
} from './session.js';

class AuthService {

  async login(email, password) {

    // Authenticate using Supabase Auth
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password
    });

    if (error) {
      throw new Error('Invalid email or password.');
    }

    if (!data.user) {
      throw new Error('Unable to identify your account.');
    }

    // Retrieve application account
    const { data: account, error: accountError } = await supabase
      .from('tbl_users')
      .select('user_id, auth_user_id, role_id, full_name, email, is_active')
      .eq('auth_user_id', data.user.id)
      .maybeSingle();

    if (accountError) {
      await supabase.auth.signOut();
      throw new Error('Unable to retrieve your account information.');
    }

    if (!account) {
      await supabase.auth.signOut();
      throw new Error(
        'Your account profile was not found. Please contact the school administrator.'
      );
    }

    if (!account.is_active) {
      await supabase.auth.signOut();
      throw new Error(
        'Your account is inactive. Please contact the school administrator.'
      );
    }

    // Retrieve role from database
    const { data: role, error: roleError } = await supabase
      .from('tbl_roles')
      .select('role_id, role_name')
      .eq('role_id', account.role_id)
      .single();

    if (roleError || !role) {
      await supabase.auth.signOut();
      throw new Error('Unable to verify your account role.');
    }

    // Map database roles to existing frontend roles
    let frontendRole;

    switch (role.role_name) {
      case 'Owner':
      case 'Registrar':
        frontendRole = Roles.ADMIN;
        break;

      case 'Parent':
        frontendRole = Roles.PARENT;
        break;

      default:
        await supabase.auth.signOut();
        throw new Error('Your account has an unsupported role.');
    }

    // Start existing frontend session
    SessionManager.getInstance().start({
      role: frontendRole,
      email: account.email
    });

    return {
      success: true,
      role: frontendRole,
      databaseRole: role.role_name,
      user: account
    };
  }

  async logout() {
    SessionManager.getInstance().end();

    const { error } = await supabase.auth.signOut();

    if (error) {
      console.error('Supabase logout error:', error);
    }

    window.location.replace('index.html');
  }
}

class LoginFormController {

  constructor(form) {
    this.form = form;
    this.service = new AuthService();

    this.submitButton = form.querySelector('#login_submit');
    this.alertBox = document.getElementById('login_alert');

    this.emailField = form.elements.email;
    this.passwordField = form.elements.password;
  }

  init() {

    // Password visibility
    const toggle = document.getElementById('toggle_password');

    if (toggle) {
      toggle.addEventListener('click', () => {
        const visible = this.passwordField.type === 'text';

        this.passwordField.type = visible ? 'password' : 'text';

        toggle.setAttribute(
          'aria-label',
          visible ? 'Show password' : 'Hide password'
        );

        toggle.setAttribute(
          'aria-pressed',
          String(!visible)
        );
      });
    }

    this.form.addEventListener('submit', (event) => {
      this.handleSubmit(event);
    });
  }

  showAlert(message, type = 'error') {
    if (!this.alertBox) return;

    this.alertBox.textContent = message;
    this.alertBox.hidden = false;

    this.alertBox.classList.toggle(
      'form-alert--success',
      type === 'success'
    );

    this.alertBox.classList.toggle(
      'form-alert--error',
      type === 'error'
    );
  }

  hideAlert() {
    if (!this.alertBox) return;

    this.alertBox.hidden = true;
    this.alertBox.textContent = '';
  }

  setLoading(loading) {
    this.submitButton.disabled = loading;

    this.submitButton.textContent = loading
      ? 'Signing In...'
      : 'Sign In';
  }

  async handleSubmit(event) {
    event.preventDefault();

    this.hideAlert();

    const email = this.emailField.value.trim().toLowerCase();
    const password = this.passwordField.value;

    if (!email || !password) {
      this.showAlert('Please enter your email and password.');
      return;
    }

    if (!this.emailField.validity.valid) {
      this.showAlert('Please enter a valid email address.');
      this.emailField.focus();
      return;
    }

    this.setLoading(true);

    try {
      const result = await this.service.login(email, password);

      this.showAlert('Login successful! Redirecting...', 'success');

      const destination = ROLE_HOME[result.role];

      if (!destination) {
        throw new Error('Your dashboard could not be identified.');
      }

      window.location.replace(destination);

    } catch (error) {
      console.error('Login error:', error);

      this.showAlert(
        error.message || 'Unable to sign in. Please try again.'
      );

      this.setLoading(false);
    }
  }
}

// Bootstrap
const loginForm = document.getElementById('login_form');

if (loginForm) {
  new LoginFormController(loginForm).init();
}
