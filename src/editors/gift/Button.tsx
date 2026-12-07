import type { ButtonHTMLAttributes } from 'react'

export function Button({className = '', ...props}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={`inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold disabled:opacity-50 ${className}`} {...props}/>
}
