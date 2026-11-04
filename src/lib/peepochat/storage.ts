import AsyncStorage from '@react-native-async-storage/async-storage'
import * as SecureStore from 'expo-secure-store'
import { Platform } from 'react-native'

const SECURE_PREFIX = 'peepochat_pocket.secure.'

export async function getJsonItem<T>(key: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(key)
    if (!raw) return null
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

export async function setJsonItem(key: string, value: unknown): Promise<void> {
  await AsyncStorage.setItem(key, JSON.stringify(value))
}

export async function removeItem(key: string): Promise<void> {
  await AsyncStorage.removeItem(key)
}

export async function getSecureItem(key: string): Promise<string | null> {
  const storageKey = `${SECURE_PREFIX}${key}`
  if (Platform.OS === 'web') {
    try {
      return localStorage.getItem(storageKey)
    } catch {
      return null
    }
  }
  try {
    return await SecureStore.getItemAsync(storageKey)
  } catch {
    return null
  }
}

export async function setSecureItem(
  key: string,
  value: string | null
): Promise<void> {
  const storageKey = `${SECURE_PREFIX}${key}`
  if (Platform.OS === 'web') {
    try {
      if (value == null) {
        localStorage.removeItem(storageKey)
      } else {
        localStorage.setItem(storageKey, value)
      }
    } catch {
      return
    }
    return
  }

  if (value == null) {
    await SecureStore.deleteItemAsync(storageKey)
  } else {
    await SecureStore.setItemAsync(storageKey, value)
  }
}
