import * as service from './{{name_kebab}}.service.js'

export async function list(req, res, next) {
  try {
    const items = await service.list()
    res.json({ items })
  } catch (err) {
    next(err)
  }
}
