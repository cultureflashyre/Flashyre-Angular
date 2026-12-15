import { endServerSession } from '../../utils/auth-utils';
import {
  Component,
  Input,
  ContentChild,
  TemplateRef,
  OnInit, 
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule, Router } from '@angular/router';
import { NotificationBellComponent } from '../notification-bell/notification-bell.component';

@Component({
  selector: 'recruiter-workflow-navbar',
  standalone: true,
  imports: [CommonModule, RouterModule, NotificationBellComponent],
  templateUrl: './recruiter-workflow-navbar.component.html',
  styleUrls: ['./recruiter-workflow-navbar.component.css'],
})
export class RecruiterWorkflowNavbarComponent implements OnInit {
  
  // Permissions
  isSuperUser: boolean = false;
  userType: string = '';

  // Visibility Flags
  showClients: boolean = false;
  showCandidates: boolean = false;
  showImport: boolean = false;

  // Existing Inputs/ContentChild
  @ContentChild('text32') text32: TemplateRef<any> | null = null;
  @ContentChild('text14') text14: TemplateRef<any> | null = null;
  @Input() link4Url: string = 'https://www.teleporthq.io';
  @ContentChild('text13') text13: TemplateRef<any> | null = null;
  @ContentChild('text10') text10: TemplateRef<any> | null = null;
  @Input() link1Url: string = 'https://www.teleporthq.io';
  @Input() imageSrc1: string = '/assets/main-logo/logo%20-%20flashyre(1500px)-200h.png';
  @Input() rootClassName: string = '';
  @Input() imageAlt11: string = 'image';
  @ContentChild('text12') text12: TemplateRef<any> | null = null;
  @ContentChild('text1411') text1411: TemplateRef<any> | null = null;
  @ContentChild('text15') text15: TemplateRef<any> | null = null;
  @ContentChild('text31') text31: TemplateRef<any> | null = null;
  @Input() imageSrc4: string =
    'https://s3-alpha-sig.figma.com/img/7583/57be/ae9594f1160471db992db1cf36ca3f46?Expires=1738540800&Key-Pair-Id=APKAQ4GOSFWCVNEHN3O4&Signature=JE7txqF-B6mlyS6vVm8jDQNtPmNVIGVkOwGQawWSQEp6~GRMYRWAujE~YfsPMSJxrYRZ8aQLddL-FDlDZ81lzmRF~Ne94jCeoFq-yaK6oGmYbn-fajTwG672CtQraNnyKi8xBDKSzTynf2LH824kvvVOz~wnWqsPrNvZhjcbGoL1HOvN2J3CcCPFr54hAh~kpQWX0U3VAtHwDCZiIVxMdxYlQdAFGXUL7y36B4Ce7P91cvdiAO~iwKAT63Faez7KXBjp~IIB1J~UZLE8S3cMQJcIiD5M-mnL9IwJxqFst5lgJGikKxP1oa8MqkBlGx3Yg3MQkRmhYnIskawUWWFVcA__';
  @ContentChild('text16') text16: TemplateRef<any> | null = null;
  @ContentChild('link1') link1: TemplateRef<any> | null = null;
  @ContentChild('text2') text2: TemplateRef<any> | null = null;
  @ContentChild('text7') text7: TemplateRef<any> | null = null;
  @Input() imageAlt4: string = 'image';
  @ContentChild('text1') text1: TemplateRef<any> | null = null;
  @Input() imageSrc11: string =
    'https://s3-alpha-sig.figma.com/img/cb33/d035/72e938963245d419674c3c2e71065794?Expires=1737331200&Key-Pair-Id=APKAQ4GOSFWCVNEHN3O4&Signature=AWePlF-pHGfkDpvAxQkVOEKn6ei0wCQlVYu2oyaio65v32g8ylOmVbTs0muKAqz~iUBe-CPQTwUxEliMP5iFCiNMWlvaUDmnDaQ-9hL50Y2Rj~XfChKWsk1VhZQeHfMHDKP3KjN5DqeJBjU3k3Y3mOBUO9Fti0wsO9NNgpx1w4Kzu2hgpAP4Tf-EvspJzKotE8oB5AZzw1Qq6A~Vf6j1~AUW5vncBp6~E1xz7xUg0j59ZNm-wCSegvZWTPmBQ0fffJ95NegzQoPhltiUTwYrUPuIYjMEMcWOY3Poet~fqbTxf8bLNC1SRF3brHyO894K9GtoUm~V7HPmDgnR9J4qTg__';
  @ContentChild('text11') text11: TemplateRef<any> | null = null;
  @ContentChild('link4') link4: TemplateRef<any> | null = null;
  @Input() imageAlt1: string = 'image';
  @ContentChild('text3') text3: TemplateRef<any> | null = null;
  @ContentChild('text9') text9: TemplateRef<any> | null = null;

  constructor(private router: Router) {}

  ngOnInit() {
    // 1. Get permissions from storage
    this.isSuperUser = localStorage.getItem('isSuperUser') === 'true';
    this.userType = localStorage.getItem('userType') || '';

    // 2. Set Visibility Rules
    // Rule: "If Recruiter do not show clients page". Also implies Clients don't see it. Only Admin sees it.
    this.showClients = this.userType === 'admin';

    // Rule: "If the user type is client do now show Clients and Candidates".
    // So Candidates is visible to Admin and Recruiter.
    this.showCandidates = this.userType === 'admin' || this.userType === 'recruiter';
    this.showImport = this.userType === 'admin' || this.userType === 'recruiter' || this.isSuperUser;
  }


  onLogout() {
    endServerSession();
    localStorage.clear();
    sessionStorage.clear();
    this.router.navigate(['/login']);
  }
}
