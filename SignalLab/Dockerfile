ARG PYTHON_VERSION=3.12
FROM python:${PYTHON_VERSION}-slim
WORKDIR /service
ENV PYTHONDONTWRITEBYTECODE=1 OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1 REQUIRE_MODEL=1
COPY requirements.txt .
RUN pip install --no-cache-dir --only-binary=:all: -r requirements.txt
COPY api.py study.py ./
COPY web/ web/
COPY models/tfidf_svm_baseline.joblib models/
USER 10001
RUN python -c "import api; api.load(api.MODEL)"
CMD ["sh","-c","exec python -m uvicorn api:app --host 0.0.0.0 --port ${PORT:-8080} --no-access-log --workers 1"]
