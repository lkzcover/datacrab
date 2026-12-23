.PHONY: build test

build: node_modules/.bin/vsce
	mkdir -p builds
	npm run package -- --out builds/

test: node_modules/.bin/vsce
	npm test

node_modules/.bin/vsce: package-lock.json
	npm ci
