import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import { NAME } from '../nexus/Nexus.ts'
import './globals.css'

export const metadata: Metadata = { title: `${NAME} · SEMF`, description: 'Projects and notes of the Society for Multidisciplinary and Fundamental Research', icons: '/logo/semf.teal.svg' }
export const viewport: Viewport = { themeColor: '#0a0a0a', width: 'device-width', initialScale: 1, maximumScale: 1 }
export default function Layout({ children }: { children: ReactNode }) { return <html lang="en"><body>{children}</body></html> }
