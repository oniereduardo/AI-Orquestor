import { Router } from 'express'
import * as controller from './{{name_kebab}}.controller.js'

const router = Router()
router.get('/', controller.list)

export default router
