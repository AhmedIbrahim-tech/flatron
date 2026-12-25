function accountCard({ title, form, fields, submit, foot = '' }) {
  return `@{
    ViewData["Title"] = "${title}";
}

<section class="ui-auth-card">
    <h1>${title}</h1>
    <form ${form} class="ui-form-stack">
        <div asp-validation-summary="ModelOnly" class="ui-alert" role="alert"></div>
${fields}
        <button type="submit" class="ui-btn ui-btn-primary">${submit}</button>${foot}
    </form>
</section>
`;
}

function field(name, label, attributes) {
  return `        <div class="ui-field">
            <label asp-for="${name}">${label}</label>
            <input asp-for="${name}" class="ui-input" ${attributes} />
            <span asp-validation-for="${name}" class="ui-error-text"></span>
        </div>`;
}

const foot = (text, href, link) => `
        <p class="ui-form-foot">${text} <a href="~/Account/${href}">${link}</a></p>`;

function loginCard(form, prefix, hidden = '') {
  return accountCard({
    title: 'Sign in',
    form,
    submit: 'Sign in',
    fields: `${hidden}${field(`${prefix}Email`, 'Email', 'autocomplete="email"')}
${field(`${prefix}Password`, 'Password', 'autocomplete="current-password"')}
        <div class="ui-check">
            <input asp-for="${prefix}RememberMe" />
            <label asp-for="${prefix}RememberMe">Keep me signed in</label>
        </div>`,
    foot: foot('No account yet?', 'Register', 'Create one'),
  });
}

function registerCard(form, prefix) {
  return accountCard({
    title: 'Create account',
    form,
    submit: 'Create account',
    fields: [
      field(`${prefix}DisplayName`, 'Name', 'autocomplete="name"'),
      field(`${prefix}Email`, 'Email', 'autocomplete="email"'),
      field(`${prefix}Password`, 'Password', 'autocomplete="new-password"'),
      field(`${prefix}ConfirmPassword`, 'Confirm password', 'autocomplete="new-password"'),
    ].join('\n'),
    foot: foot('Already registered?', 'Login', 'Sign in'),
  });
}

export function renderLoginView({ ns }) {
  return `@model ${ns}.Web.ViewModels.Account.LoginViewModel
${loginCard('asp-action="Login" method="post"', '', '        <input type="hidden" asp-for="ReturnUrl" />\n')}`;
}

export function renderRegisterView({ ns }) {
  return `@model ${ns}.Web.ViewModels.Account.RegisterViewModel
${registerCard('asp-action="Register" method="post"', '')}`;
}

export function renderRazorLoginPage({ ns }) {
  return `@page
@model ${ns}.Web.Pages.Account.LoginModel
${loginCard('method="post"', 'Input.')}`;
}

export function renderRazorRegisterPage({ ns }) {
  return `@page
@model ${ns}.Web.Pages.Account.RegisterModel
${registerCard('method="post"', 'Input.')}`;
}

export function renderRazorLogoutPage({ ns }) {
  return `@page
@model ${ns}.Web.Pages.Account.LogoutModel
${accountCard({
    title: 'Sign out',
    form: 'method="post"',
    fields: '        <p class="ui-note">You will need to sign in again to make changes.</p>',
    submit: 'Sign out',
  })}`;
}

export function renderAccountLinks() {
  return `@if (User.Identity?.IsAuthenticated == true)
{
    <form action="@Url.Content("~/Account/Logout")" method="post" asp-antiforgery="true">
        <button type="submit" class="ui-btn ui-btn-ghost" title="@User.Identity.Name">Sign out</button>
    </form>
}
else
{
    <a href="~/Account/Login" class="ui-btn ui-btn-ghost">Sign in</a>
}
`;
}

export function renderAccessDenied({ isRazor }) {
  return `${isRazor ? '@page\n' : ''}@{
    ViewData["Title"] = "No access";
}

<div class="ui-public-header">
    <h1>You do not have access to this page</h1>
    <p class="ui-lead">Ask an administrator for permission, or sign in with another account.</p>
</div>
<div class="ui-actions">
    <a href="~/" class="ui-btn ui-btn-primary">Go to the home page</a>
</div>
`;
}
