import { Routes } from "@angular/router";
import { AuthLayoutComponent } from "./layouts/auth-layout/auth-layout.component";
import { DashboardLayoutComponent } from "./layouts/dashboard-layout/dashboard-layout.component";
import { WebsiteLayoutComponent } from "./layouts/website-layout/website-layout.component";
import { HomePageComponent } from "./features/home/home.page";
import { LoginPageComponent } from "./features/auth/login.page";
import { RegisterPageComponent } from "./features/auth/register.page";
import { ForgotPasswordPageComponent } from "./features/auth/forgot-password.page";
import { DashboardPageComponent } from "./features/dashboard/dashboard.page";
import {
  generatedDashboardRoutes,
  generatedWebsiteRoutes,
} from "./router/generated-routes";

export const routes: Routes = [
  {
    path: "",
    component: WebsiteLayoutComponent,
    children: [{ path: "", title: "__DISPLAY_NAME__", component: HomePageComponent }, ...generatedWebsiteRoutes],
  },
  {
    path: "",
    component: AuthLayoutComponent,
    children: [
      { path: "login", title: "Sign in", component: LoginPageComponent },
      { path: "register", title: "Create account", component: RegisterPageComponent },
      { path: "forgot-password", title: "Reset password", component: ForgotPasswordPageComponent },
    ],
  },
  {
    path: "dashboard",
    component: DashboardLayoutComponent,
    children: [
      { path: "", title: "Overview", component: DashboardPageComponent },
      ...generatedDashboardRoutes,
    ],
  },
];
