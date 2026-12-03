package {{name_flat}}

import "context"

type Item struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type Repository interface {
	FindAll(ctx context.Context) ([]Item, error)
}
