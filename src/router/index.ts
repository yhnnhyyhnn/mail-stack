import { createRouter, createWebHashHistory } from 'vue-router'

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'dashboard', component: () => import('../views/Dashboard.vue') },
    { path: '/inbox', name: 'inbox', component: () => import('../views/Inbox.vue') },
    { path: '/batch', name: 'batch', component: () => import('../views/BatchCreate.vue') },
    { path: '/compose', name: 'compose', component: () => import('../views/Compose.vue') },
    { path: '/settings', name: 'settings', component: () => import('../views/Settings.vue') }
  ]
})

export default router
