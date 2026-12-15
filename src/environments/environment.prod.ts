
export const environment = {
  production: true,
  turnstileSiteKey: '0x4AAAAAAFQZ5jdHOg2xswXY',
  apiUrl: 'https://flashyre-api-prod-248015880631.asia-south1.run.app/',
  websocketUrl: 'https://flashyre-api-prod-248015880631.asia-south1.run.app/',

  defaultProfilePicture: 'https://storage.googleapis.com/cflashyre-prod-b6/default_images/profile-placeholder.jpg',
  defaultCompanyIcon: 'https://storage.googleapis.com/cflashyre-prod-b6/default_images/defaultCompanyIcon.png',

  fh_logo_thumbnail: 'https://storage.googleapis.com/cflashyre-prod-b6/default_images/fh_logo_thumbnail.png',
  chcs_logo_thumbnail: 'https://storage.googleapis.com/cflashyre-prod-b6/default_images/chcs_logo_thumbnail.jfif',

  mcq_upload_template: 'https://storage.googleapis.com/cflashyre-prod-b6/mcq_question_upload_template/flashyre_mcq_questions_template.xlsx',
  googleMapsApiKey: 'AIzaSyA56OIP2FT8Jffc4t8mMT0dUHd8QUdndaI',
  googleClientId: '737159065018-mc8kh5samvktn6mgjov77orl3rn7n4dn.apps.googleusercontent.com',

  firebase: {
    apiKey: "AIzaSyBsgTkQFm6iYKIrpnrTsVg3X5WHs7eVL_E",
    authDomain: "flashyre-prod-506909-ad9c6.firebaseapp.com",
    projectId: "flashyre-prod-506909-ad9c6",
    storageBucket: "flashyre-prod-506909-ad9c6.firebasestorage.app",
    messagingSenderId: "1029867727867",
    appId: "1:1029867727867:web:fb4279d31d3bb0f715795e"
  },
  grafanaFaro: {
    enabled: true, // Will activate as soon as URL is added
    url: '', // e.g. 'https://faro-collector-prod-us-central-0.grafana.net/collect/your-app-key'
    appName: 'flashyre-angular',
    environment: 'production',
  },
};
