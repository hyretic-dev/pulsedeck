import { Component, signal, inject } from '@angular/core';
import {
  Router,
  NavigationStart,
  RouterOutlet,
  RouterModule
} from '@angular/router';
import { trigger, style, animate, transition } from '@angular/animations';
import { environment } from '../../../environments/environment';
import { SidebarLeft } from '../sidebar-left/sidebar-left';
import { SupportBannerComponent } from '../support-banner.component';
import { SidebarRight } from '../sidebar-right/sidebar-right';
import { FeedbackBadgeComponent } from '../../features/feedback/feedback-badge/feedback-badge.component';
import { ChatbotComponent } from '../../shared/components/chatbot/chatbot.component';
import { ThemeService } from '../../shared/services/theme.service';
import { OrganizationService } from '../../shared/services/organization.service';
import { PulseLogoComponent } from '../../shared/components/pulse-logo.component';
import { DrawerModule } from 'primeng/drawer';
import { ButtonModule } from 'primeng/button';
import { TooltipModule } from 'primeng/tooltip';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

@Component({
  selector: 'app-main-layout',
  imports: [
    PulseLogoComponent,
    RouterOutlet,
    RouterModule,
    SidebarLeft,
    SidebarRight,
    SupportBannerComponent,
    FeedbackBadgeComponent,
    ChatbotComponent,
    DrawerModule,
    ButtonModule,
    TooltipModule,
  ],
  templateUrl: './main-layout.html',
  styleUrl: './main-layout.css',
  animations: [
    trigger('workspaceAnimation', [
      transition(':enter', [
        style({ opacity: 0, transform: 'translateY(10px)' }),
        animate('300ms ease-out', style({ opacity: 1, transform: 'translateY(0)' }))
      ]),
      transition('* => *', [
        style({ opacity: 0, transform: 'translateY(10px)' }),
        animate('300ms ease-out', style({ opacity: 1, transform: 'translateY(0)' }))
      ])
    ])
  ]
})
export class MainLayout {
  theme = inject(ThemeService);
  orgService = inject(OrganizationService);
  private router = inject(Router);

  leftSidebarVisible = signal(false);
  rightSidebarVisible = signal(false);
  footerMenuOpen = signal(false);

  /** Impressum, Datenschutz und Handbuch liegen auf der Website. */
  readonly websiteUrl = environment.websiteUrl;

  /** Desktop: Right sidebar collapsed state (default: expanded) */
  rightSidebarCollapsed = signal(false);

  constructor() {
    this.router.events.pipe(takeUntilDestroyed()).subscribe(event => {
      if (event instanceof NavigationStart) {
        this.leftSidebarVisible.set(false);
        this.rightSidebarVisible.set(false);
        this.footerMenuOpen.set(false);
      }
    });
  }

  toggleRightSidebar() {
    this.rightSidebarCollapsed.update(v => !v);
  }
}
