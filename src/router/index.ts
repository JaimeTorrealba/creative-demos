import { createRouter, createWebHistory } from 'vue-router'
import HomeView from '../views/HomeView.vue'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/',
      name: 'home',
      component: HomeView
    },
    {
      path: '/magic-card',
      name: 'magic-card',
      component: () => import('../views/MagicCardView.vue')
    },
    {
      path: '/hair-mesh',
      name: 'hair-mesh',
      component: () => import('../views/HairMeshView.vue')
    },
    {
      path: '/snow',
      name: 'snow',
      component: () => import('../views/SnowView.vue')
    },
    {
      path: '/:pathMatch(.*)*',
      name: 'not-found',
      component: () => import('../views/NotFoundView.vue')
    }
  ]
})

export default router
