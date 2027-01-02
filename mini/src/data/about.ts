import pkg from '../../package.json'
import type { TechStackItem } from '@/types/about'

/** 小程序版本（取客户端 package.json，不随站点接口下发） */
export const appVersion = pkg.version

// 小程序技术栈（取自 package.json），每项配品牌 logo
export const techStack: TechStackItem[] = [
  { name: 'uni-app', logo: '/static/tech/uni-app.svg' },
  { name: 'Vue 3', logo: '/static/tech/vue.svg' },
  { name: 'wot-design-uni', logo: '/static/tech/wot-design-uni.svg' },
  { name: 'UnoCSS', logo: '/static/tech/unocss.svg' },
  { name: 'TypeScript', logo: '/static/tech/typescript.svg' },
  { name: 'Vite', logo: '/static/tech/vite.svg' },
  { name: 'Sass', logo: '/static/tech/sass.svg' },
]
