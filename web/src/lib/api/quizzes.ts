import { quizEndpoints, type RequestOptions } from '@pointfinder/api'
import apiClient from './client'

const path = (absolute: string) => absolute.replace(/^\/api\//, '/')
const config = (options?: RequestOptions) => ({ headers: options?.headers, params: options?.query, signal: options?.signal })

export const quizzesApi = quizEndpoints({
  get: async <T>(url: string, options?: RequestOptions): Promise<T> => (await apiClient.get<T>(path(url), config(options))).data,
  post: async <T>(url: string, body?: unknown, options?: RequestOptions): Promise<T> => (await apiClient.post<T>(path(url), body, config(options))).data,
  put: async <T>(url: string, body?: unknown, options?: RequestOptions): Promise<T> => (await apiClient.put<T>(path(url), body, config(options))).data,
  delete: async <T>(url: string, options?: RequestOptions): Promise<T> => (await apiClient.delete<T>(path(url), config(options))).data,
})
